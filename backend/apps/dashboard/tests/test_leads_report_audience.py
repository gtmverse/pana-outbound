"""Tests for leads report audience breakdown when filtered by event."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.dashboard.api.reports.leads import get_leads_report_data
from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadsReportAudienceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="leads-report-audience@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Report Audience WS")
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
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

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
        return lead

    def test_by_audience_when_no_event_filter_defaults_to_all(self):
        person = self._person("any@example.com")
        self._lead(person, self.event_b)
        data = get_leads_report_data(
            self.workspace.id,
            {"start": "2026-01-01", "end": "2026-12-31"},
        )
        self.assertEqual(len(data["breakdowns"]["by_audience"]), 2)
        self.assertIn("new_attendees", data["kpis"])
        self.assertIn("returning_attendees", data["kpis"])

    def test_by_audience_when_event_filtered(self):
        new_person = self._person("new@example.com")
        returning_person = self._person("returning@example.com")
        self._lead(returning_person, self.event_a, offset_minutes=0)
        self._lead(new_person, self.event_b, offset_minutes=10)
        self._lead(returning_person, self.event_b, offset_minutes=20)

        data = get_leads_report_data(
            self.workspace.id,
            {
                "start": "2026-01-01",
                "end": "2026-12-31",
                "event_id": str(self.event_b.id),
            },
        )

        self.assertEqual(data["kpis"]["new_attendees"], 1)
        self.assertEqual(data["kpis"]["returning_attendees"], 1)
        self.assertEqual(data["kpis"]["total_attendees"], 2)
        audience = {row["key"]: row["count"] for row in data["breakdowns"]["by_audience"]}
        self.assertEqual(audience["new"], 1)
        self.assertEqual(audience["returning"], 1)

    def test_by_audience_when_event_id_all(self):
        """
        When event_id is explicitly "all", the report should still compute
        new/returning attendee KPIs across the selected date window.
        """
        new_person = self._person("new-all@example.com")
        returning_person = self._person("returning-all@example.com")

        # Prior attendance outside the report window.
        self._lead(returning_person, self.event_a, offset_minutes=-576000)  # ~400 days ago

        # First in-window attendance for returning_person.
        self._lead(returning_person, self.event_b, offset_minutes=0)
        self._lead(new_person, self.event_b, offset_minutes=10)

        data = get_leads_report_data(
            self.workspace.id,
            {
                "start": "2026-01-01",
                "end": "2026-12-31",
                "event_id": "all",
            },
        )

        self.assertEqual(data["kpis"]["total_attendees"], 2)
        self.assertEqual(data["kpis"]["new_attendees"], 1)
        self.assertEqual(data["kpis"]["returning_attendees"], 1)

        audience = {row["key"]: row["count"] for row in data["breakdowns"]["by_audience"]}
        self.assertEqual(audience["new"], 1)
        self.assertEqual(audience["returning"], 1)

    def test_by_audience_all_events_counts_recaptured_returning(self):
        """One-lead recapture: returning at event B must appear in all-events stats."""
        from apps.leads.services.lead_recapture import recapture_lead

        person = self._person("recapture-all@example.com")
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

        data = get_leads_report_data(
            self.workspace.id,
            {
                "start": "2026-01-01",
                "end": "2026-12-31",
                "event_id": "all",
            },
        )

        self.assertGreaterEqual(data["kpis"]["returning_attendees"], 1)
        self.assertEqual(data["kpis"]["total_attendees"], 1)

    def test_api_includes_by_audience_for_event_filter(self):
        person = self._person("api@example.com")
        self._lead(person, self.event_b)
        url = f"/api/v1/{self.workspace.id}/dashboard/reports/leads/"
        response = self.client.get(
            url,
            {
                "start": "2026-01-01",
                "end": "2026-12-31",
                "event_id": str(self.event_b.id),
            },
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data["breakdowns"]["by_audience"]), 2)
        self.assertEqual(response.data["kpis"]["new_attendees"], 1)
