"""Tests for per-event lead audience stats (new vs returning attendees)."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.lead_audience_stats import compute_lead_audience_stats
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadAudienceStatsServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="audience@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Audience WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event_a = Event.objects.create(
            workspace=self.workspace,
            name="Event A",
            owner=self.user,
            start_date="2026-01-10",
            end_date="2026-01-11",
        )
        self.event_b = Event.objects.create(
            workspace=self.workspace,
            name="Event B",
            owner=self.user,
            start_date="2026-04-10",
            end_date="2026-04-11",
        )

    def _person(self, email: str) -> Person:
        return Person.objects.create(primary_email=email, full_name=email.split("@")[0])

    def _lead(self, person, event, *, offset_minutes: int = 0) -> Lead:
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=event,
            first_name="Test",
            last_name="User",
            captured_by=self.user,
        )
        if offset_minutes:
            Lead.objects.filter(pk=lead.pk).update(
                captured_at=timezone.now() + timedelta(minutes=offset_minutes),
            )
            lead.refresh_from_db()
        return lead

    def test_first_time_attendee_is_new(self):
        person = self._person("new@example.com")
        self._lead(person, self.event_b)
        stats = compute_lead_audience_stats(self.workspace.id, self.event_b.id)
        self.assertEqual(stats["total_attendees"], 1)
        self.assertEqual(stats["new_attendees"], 1)
        self.assertEqual(stats["returning_attendees"], 0)

    def test_prior_event_makes_returning_at_second_event(self):
        person = self._person("gowtham@example.com")
        self._lead(person, self.event_a, offset_minutes=0)
        self._lead(person, self.event_b, offset_minutes=60)
        stats_b = compute_lead_audience_stats(self.workspace.id, self.event_b.id)
        self.assertEqual(stats_b["total_attendees"], 1)
        self.assertEqual(stats_b["new_attendees"], 0)
        self.assertEqual(stats_b["returning_attendees"], 1)
        stats_a = compute_lead_audience_stats(self.workspace.id, self.event_a.id)
        self.assertEqual(stats_a["new_attendees"], 1)
        self.assertEqual(stats_a["returning_attendees"], 0)

    def test_recapture_keeps_prior_event_in_list_and_returning_on_latest(self):
        """One lead moved to event B still counts on A and is returning on B."""
        from datetime import timedelta

        from apps.leads.models.activity import LeadActivity
        from apps.leads.services.lead_list_queryset import (
            filter_workspace_leads_queryset,
            workspace_leads_queryset,
        )
        from apps.leads.services.lead_recapture import recapture_lead

        person = self._person("multi@example.com")
        lead = self._lead(person, self.event_a, offset_minutes=0)
        Lead.objects.filter(pk=lead.pk).update(
            captured_at=timezone.now() - timedelta(days=30),
        )
        lead.refresh_from_db()

        recapture_lead(
            lead,
            incoming_data={"event": self.event_b, "source": "manual"},
            user=self.user,
            source="manual",
        )
        lead.refresh_from_db()
        self.assertEqual(lead.event_id, self.event_b.id)

        # History activities exist for both events
        actions = list(
            LeadActivity.objects.filter(lead=lead).values_list("action", flat=True)
        )
        self.assertTrue(
            any(
                a
                in (
                    "event_attendance",
                    "new_event_attendance",
                    "returning_event_attendance",
                    "lead_recaptured",
                )
                for a in actions
            )
        )

        stats_a = compute_lead_audience_stats(self.workspace.id, self.event_a.id)
        self.assertEqual(stats_a["total_attendees"], 1)
        self.assertEqual(stats_a["returning_attendees"], 0)

        stats_b = compute_lead_audience_stats(self.workspace.id, self.event_b.id)
        self.assertEqual(stats_b["total_attendees"], 1)
        self.assertEqual(stats_b["returning_attendees"], 1)

        class Params(dict):
            def get(self, key, default=None):
                return super().get(key, default)

        request = type("Req", (), {"query_params": Params()})()
        base = workspace_leads_queryset(self.workspace.id)
        list_a = filter_workspace_leads_queryset(
            base,
            request,
            event_id=str(self.event_a.id),
            workspace_id=str(self.workspace.id),
        )
        list_b = filter_workspace_leads_queryset(
            base,
            request,
            event_id=str(self.event_b.id),
            workspace_id=str(self.workspace.id),
        )
        self.assertIn(lead.id, set(list_a.values_list("id", flat=True)))
        self.assertIn(lead.id, set(list_b.values_list("id", flat=True)))

    def test_duplicate_capture_same_event_counts_once_as_new(self):
        person = self._person("dup@example.com")
        self._lead(person, self.event_a, offset_minutes=0)
        self._lead(person, self.event_a, offset_minutes=5)
        stats = compute_lead_audience_stats(self.workspace.id, self.event_a.id)
        self.assertEqual(stats["total_attendees"], 1)
        self.assertEqual(stats["new_attendees"], 1)
        self.assertEqual(stats["returning_attendees"], 0)
        self.assertEqual(stats["lead_count"], 2)
        self.assertEqual(stats["duplicate_leads"], 1)

    def test_crm_imported_leads_count_at_event(self):
        lead = self._lead(self._person("crm@example.com"), self.event_a, offset_minutes=0)
        Lead.objects.filter(pk=lead.pk).update(source="hubspot")
        stats = compute_lead_audience_stats(self.workspace.id, self.event_a.id)
        self.assertEqual(stats["total_attendees"], 1)
        self.assertEqual(stats["duplicate_leads"], 0)

    def test_deleted_lead_drops_from_count(self):
        lead = self._lead(self._person("gone@example.com"), self.event_a, offset_minutes=0)
        lead.delete()
        stats = compute_lead_audience_stats(self.workspace.id, self.event_a.id)
        self.assertEqual(stats["total_attendees"], 0)
        self.assertEqual(stats["lead_count"], 0)

    def test_prior_manual_lead_without_event_still_new_at_first_event(self):
        person = self._person("manual@example.com")
        manual = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=None,
            first_name="Manual",
            last_name="Lead",
            captured_by=self.user,
        )
        Lead.objects.filter(pk=manual.pk).update(
            captured_at=timezone.now() - timedelta(days=30),
        )
        self._lead(person, self.event_b, offset_minutes=0)
        stats = compute_lead_audience_stats(self.workspace.id, self.event_b.id)
        self.assertEqual(stats["total_attendees"], 1)
        self.assertEqual(stats["new_attendees"], 1)
        self.assertEqual(stats["returning_attendees"], 0)

    def test_mixed_new_and_returning(self):
        new_person = self._person("brand@example.com")
        returning_person = self._person("repeat@example.com")
        self._lead(returning_person, self.event_a, offset_minutes=0)
        self._lead(new_person, self.event_b, offset_minutes=10)
        self._lead(returning_person, self.event_b, offset_minutes=20)
        stats = compute_lead_audience_stats(self.workspace.id, self.event_b.id)
        self.assertEqual(stats["total_attendees"], 2)
        self.assertEqual(stats["new_attendees"], 1)
        self.assertEqual(stats["returning_attendees"], 1)

    def test_all_events_stats_include_returning_from_any_event(self):
        from apps.dashboard.api.insights._shared import range_window
        from apps.leads.services.lead_audience_stats import (
            compute_all_events_audience_stats,
        )

        returning_person = self._person("all-events-return@example.com")
        new_person = self._person("all-events-new@example.com")
        self._lead(returning_person, self.event_a, offset_minutes=0)
        self._lead(new_person, self.event_b, offset_minutes=10)
        self._lead(returning_person, self.event_b, offset_minutes=20)

        start_dt, end_dt = range_window(
            timezone.now().date() - timedelta(days=365),
            timezone.now().date(),
        )
        stats = compute_all_events_audience_stats(
            self.workspace.id,
            start_dt,
            end_dt,
        )
        self.assertEqual(stats["total_attendees"], 2)
        self.assertEqual(stats["new_attendees"], 1)
        self.assertEqual(stats["returning_attendees"], 1)

    def test_attendee_type_filter_on_lead_list(self):
        from apps.leads.services.lead_list_queryset import (
            filter_workspace_leads_queryset,
            workspace_leads_queryset,
        )

        new_person = self._person("filter-new@example.com")
        returning_person = self._person("filter-return@example.com")
        self._lead(returning_person, self.event_a, offset_minutes=0)
        lead_new = self._lead(new_person, self.event_b, offset_minutes=10)
        lead_returning = self._lead(returning_person, self.event_b, offset_minutes=20)

        class Params(dict):
            def get(self, key, default=None):
                return super().get(key, default)

        request = type("Req", (), {"query_params": Params()})()
        base = workspace_leads_queryset(self.workspace.id)
        request.query_params["attendee_type"] = "new"
        new_qs = filter_workspace_leads_queryset(
            base,
            request,
            event_id=str(self.event_b.id),
            workspace_id=str(self.workspace.id),
        )
        self.assertEqual(set(new_qs.values_list("id", flat=True)), {lead_new.id})

        request.query_params["attendee_type"] = "returning"
        returning_qs = filter_workspace_leads_queryset(
            base,
            request,
            event_id=str(self.event_b.id),
            workspace_id=str(self.workspace.id),
        )
        self.assertEqual(
            set(returning_qs.values_list("id", flat=True)),
            {lead_returning.id},
        )


class EventLeadAudienceStatsApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="audience-api@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Audience API WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = (
            f"/api/v1/{self.workspace.id}/events/{self.event.id}/lead-audience-stats/"
        )

    def test_get_audience_stats(self):
        person = Person.objects.create(
            primary_email="api@example.com",
            full_name="API Lead",
        )
        Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            first_name="API",
            last_name="Lead",
            captured_by=self.user,
        )
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["total_attendees"], 1)
        self.assertEqual(response.data["new_attendees"], 1)
