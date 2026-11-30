"""Tests for cross-event person history."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.leads.services.person_event_history import build_person_event_history_entries
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class PersonEventHistoryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="person-history@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Person History WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event_a = Event.objects.create(
            workspace=self.workspace,
            name="Mobile World Congress 2026",
            owner=self.user,
            start_date="2026-02-01",
            end_date="2026-02-03",
        )
        self.event_b = Event.objects.create(
            workspace=self.workspace,
            name="Mobile World Congress 2027",
            owner=self.user,
            start_date="2027-02-01",
            end_date="2027-02-03",
        )
        self.person = Person.objects.create(
            primary_email="attendee@example.com",
            full_name="Attendee",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            event=self.event_a,
            email="attendee@example.com",
            first_name="Attendee",
            last_name="One",
            source="manual",
            captured_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_history_includes_cross_event_activity_on_single_lead(self):
        LeadActivity.objects.create(
            lead=self.lead,
            user=self.user,
            action="event_attendance",
            details=f"Attended {self.event_a.name}",
            changes={
                "event_id": str(self.event_a.id),
                "event_name": self.event_a.name,
                "event_date": str(self.event_a.start_date),
                "source": "manual",
            },
        )
        LeadActivity.objects.create(
            lead=self.lead,
            user=self.user,
            action="event_attendance",
            details=f"Attended {self.event_b.name}",
            changes={
                "event_id": str(self.event_b.id),
                "event_name": self.event_b.name,
                "event_date": str(self.event_b.start_date),
                "source": "manual",
            },
        )
        self.lead.event = self.event_b
        self.lead.event_name = self.event_b.name
        self.lead.event_date = self.event_b.start_date
        self.lead.save()

        entries = build_person_event_history_entries(
            self.workspace.id,
            self.person.id,
            current_lead_id=str(self.lead.id),
        )
        event_names = {entry["event_name"] for entry in entries}
        self.assertIn(self.event_a.name, event_names)
        self.assertIn(self.event_b.name, event_names)
        self.assertEqual(len(entries), 2)

    def test_history_api_returns_multiple_events(self):
        LeadActivity.objects.create(
            lead=self.lead,
            user=self.user,
            action="event_attendance",
            details=f"Attended {self.event_a.name}",
            changes={
                "event_id": str(self.event_a.id),
                "event_name": self.event_a.name,
                "event_date": str(self.event_a.start_date),
                "source": "manual",
            },
        )
        LeadActivity.objects.create(
            lead=self.lead,
            user=self.user,
            action="event_attendance",
            details=f"Attended {self.event_b.name}",
            changes={
                "event_id": str(self.event_b.id),
                "event_name": self.event_b.name,
                "event_date": str(self.event_b.start_date),
                "source": "manual",
            },
        )

        url = (
            f"/api/v1/{self.workspace.id}/leads/persons/{self.person.id}/history/"
            f"?current_lead_id={self.lead.id}"
        )
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        names = {row["event_name"] for row in response.data}
        self.assertIn(self.event_a.name, names)
        self.assertIn(self.event_b.name, names)

    def test_recapture_at_new_event_preserves_prior_event_history(self):
        from apps.leads.services.lead_recapture import recapture_lead

        recapture_lead(
            self.lead,
            incoming_data={
                "event": self.event_b,
                "first_name": "Attendee",
                "last_name": "One",
                "source": "manual",
            },
            user=self.user,
            source="manual",
        )

        entries = build_person_event_history_entries(
            self.workspace.id,
            self.person.id,
            current_lead_id=str(self.lead.id),
        )
        event_names = {entry["event_name"] for entry in entries}
        self.assertIn(self.event_a.name, event_names)
        self.assertIn(self.event_b.name, event_names)
