"""?checked_in=true on the leads list: only people whose registration was checked in."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.events.models.hosting import EventParticipant
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(CELERY_TASK_ALWAYS_EAGER=True)
class LeadCheckedInFilterTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="checkin-filter@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Check-in WS")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin", is_active=True)
        self.event = Event.objects.create(
            workspace=self.workspace, name="Hosted Summit", owner=self.user, start_date="2026-06-01",
        )
        self.other_event = Event.objects.create(
            workspace=self.workspace, name="Other Summit", owner=self.user, start_date="2026-07-01",
        )
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    def _lead(self, email, event=None):
        person = Person.objects.create(primary_email=email, full_name=email.split("@")[0])
        return Lead.objects.create(
            workspace=self.workspace, event=event or self.event, person=person,
            first_name=email.split("@")[0], email=email, source="manual", captured_by=self.user,
        )

    def _register(self, lead, status, event=None):
        return EventParticipant.objects.create(
            event=event or self.event, workspace=self.workspace, lead=lead,
            first_name=lead.first_name, email=lead.email, status=status,
        )

    def _emails(self, **params):
        resp = self.client.get(self.url, params)
        self.assertEqual(resp.status_code, 200, resp.data)
        rows = resp.data.get("results", resp.data)
        return {r["email"] for r in rows}

    def test_only_checked_in_registrations_for_this_event(self):
        arrived = self._lead("arrived@example.com")
        self._register(arrived, EventParticipant.Status.CHECKED_IN)
        registered = self._lead("registered@example.com")
        self._register(registered, EventParticipant.Status.REGISTERED)
        self._lead("booth-scan@example.com")  # captured, never registered
        elsewhere = self._lead("elsewhere@example.com", event=self.other_event)
        self._register(elsewhere, EventParticipant.Status.CHECKED_IN, event=self.other_event)

        self.assertEqual(
            self._emails(event_id=str(self.event.id), checked_in="true"),
            {"arrived@example.com"},
        )

    def test_without_the_flag_every_event_lead_is_listed(self):
        arrived = self._lead("arrived@example.com")
        self._register(arrived, EventParticipant.Status.CHECKED_IN)
        self._lead("booth-scan@example.com")

        self.assertEqual(
            self._emails(event_id=str(self.event.id)),
            {"arrived@example.com", "booth-scan@example.com"},
        )
