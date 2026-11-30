"""Tests for event registered vs checked-in stats."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.services.event_checkin_stats import compute_event_checkin_stats
from apps.leads.models import Lead, Person
from apps.leads.services.lead_event_attendance import log_lead_checkin
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventCheckinStatsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="checkin-stats@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Checkin WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Hosted Summit",
            owner=self.user,
            start_date="2026-09-10",
            end_date="2026-09-11",
            custom_fields_data={"event_participation": "owned"},
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _make_lead(self, *, email, source="form", checked_in=False):
        person = Person.objects.create(primary_email=email, full_name=email)
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            first_name="Test",
            last_name="User",
            email=email,
            source=source,
            event_lead_source="registration_form" if source == "form" else "",
        )
        if checked_in:
            lead.custom_fields_data = {"checked_in": True}
            lead.save(update_fields=["custom_fields_data"])
            log_lead_checkin(lead, user=self.user)
        return lead

    def test_compute_stats_registered_vs_checked_in(self):
        self._make_lead(email="a@example.com", source="form", checked_in=True)
        self._make_lead(email="b@example.com", source="form", checked_in=False)
        self._make_lead(email="c@example.com", source="manual", checked_in=False)

        stats = compute_event_checkin_stats(self.workspace.id, self.event.id)
        self.assertEqual(stats["registered_count"], 2)
        self.assertEqual(stats["registered_checked_in_count"], 1)
        self.assertEqual(stats["not_checked_in_count"], 1)
        self.assertEqual(stats["checked_in_pct"], 50)
        # manual lead with no check-in is not in checked_in_count
        self.assertEqual(stats["checked_in_count"], 1)

    def test_api_checkin_stats_endpoint(self):
        self._make_lead(email="api@example.com", source="form", checked_in=True)
        url = (
            f"/api/v1/{self.workspace.id}/events/{self.event.id}/checkin-stats/"
        )
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["registered_count"], 1)
        self.assertEqual(resp.data["registered_checked_in_count"], 1)
        self.assertEqual(resp.data["checked_in_pct"], 100)
