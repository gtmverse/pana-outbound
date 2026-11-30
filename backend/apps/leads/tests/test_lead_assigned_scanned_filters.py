"""Tests for assigned_to and scanned source lead list filters."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadAssignedScannedFilterTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="lead-assigned-filter@test.com",
            password="secret123",
        )
        self.other = User.objects.create_user(
            email="lead-assigned-other@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Assigned Filter WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.other,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Filter Summit",
            owner=self.user,
            start_date="2026-06-01",
        )
        self.url = f"/api/v1/{self.workspace.id}/leads/"

        def make_lead(email, *, source="manual", assigned_to=None):
            person = Person.objects.create(
                primary_email=email,
                full_name=email.split("@")[0],
            )
            return Lead.objects.create(
                workspace=self.workspace,
                event=self.event,
                person=person,
                first_name=email.split("@")[0],
                last_name="Test",
                email=email,
                source=source,
                captured_by=self.user,
                assigned_to=assigned_to,
                lead_score=80 if email.startswith("hot") else 10,
            )

        self.my_lead = make_lead("mine@example.com", assigned_to=self.user)
        self.other_lead = make_lead("other@example.com", assigned_to=self.other)
        self.unassigned_lead = make_lead("open@example.com")
        self.ocr_lead = make_lead("scan@example.com", source="ocr")
        self.qr_lead = make_lead("qr@example.com", source="qr")
        self.card_lead = make_lead("card@example.com", source="business_card")
        self.manual_lead = make_lead("manual@example.com", source="manual")
        self.hot_unassigned = make_lead("hot@example.com")

        self.client.force_authenticate(user=self.user)

    def _emails(self, response):
        data = response.json()
        rows = data.get("results", data)
        return {row["email"] for row in rows}

    def test_assigned_to_filters_my_leads(self):
        response = self.client.get(
            self.url,
            {"assigned_to": "mine"},
        )
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("mine@example.com", emails)
        self.assertNotIn("other@example.com", emails)
        self.assertNotIn("open@example.com", emails)

    def test_assigned_to_mine_includes_captured_by(self):
        captured_only = Person.objects.create(
            primary_email="captured-only@example.com",
            full_name="Captured Only",
        )
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=captured_only,
            first_name="Captured",
            last_name="Only",
            email="captured-only@example.com",
            source="manual",
            captured_by=self.user,
            assigned_to=None,
        )
        response = self.client.get(self.url, {"assigned_to": "mine"})
        emails = self._emails(response)
        self.assertIn("captured-only@example.com", emails)

    def test_assigned_to_filters_by_user_id(self):
        response = self.client.get(
            self.url,
            {"assigned_to": str(self.user.id)},
        )
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("mine@example.com", emails)
        self.assertNotIn("other@example.com", emails)
        self.assertNotIn("open@example.com", emails)

    def test_assigned_to_unassigned(self):
        response = self.client.get(self.url, {"assigned_to": "unassigned"})
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("open@example.com", emails)
        self.assertIn("hot@example.com", emails)
        self.assertNotIn("mine@example.com", emails)
        self.assertNotIn("other@example.com", emails)

    def test_source_scanned_includes_mobile_capture_sources(self):
        response = self.client.get(self.url, {"source": "scanned"})
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("scan@example.com", emails)
        self.assertIn("qr@example.com", emails)
        self.assertIn("card@example.com", emails)
        self.assertNotIn("manual@example.com", emails)

    def test_score_range_high(self):
        response = self.client.get(self.url, {"score_range": "high"})
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("hot@example.com", emails)
        self.assertIn("mine@example.com", emails)
        self.assertNotIn("open@example.com", emails)

    def test_event_condition_filter_is(self):
        other_event = Event.objects.create(
            workspace=self.workspace,
            name="Other Summit",
            owner=self.user,
            start_date="2026-07-01",
        )
        person = Person.objects.create(
            primary_email="other-event@example.com",
            full_name="Other Event",
        )
        Lead.objects.create(
            workspace=self.workspace,
            event=other_event,
            person=person,
            first_name="Other",
            last_name="Event",
            email="other-event@example.com",
            source="manual",
            captured_by=self.user,
        )
        response = self.client.get(
            self.url,
            {"flt": f"event|is|{self.event.id}"},
        )
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("mine@example.com", emails)
        self.assertNotIn("other-event@example.com", emails)

    def test_event_condition_filter_empty(self):
        person = Person.objects.create(
            primary_email="no-event@example.com",
            full_name="No Event",
        )
        Lead.objects.create(
            workspace=self.workspace,
            event=None,
            person=person,
            first_name="No",
            last_name="Event",
            email="no-event@example.com",
            source="manual",
            captured_by=self.user,
        )
        response = self.client.get(self.url, {"flt": "event|empty|1"})
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("no-event@example.com", emails)
        self.assertNotIn("mine@example.com", emails)
