"""Session title and workspace Event must stay separate on demo booking create/list."""

import uuid
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import DemoBooking, Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DemoBookingWorkspaceEventCreateTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="demo-event@test.com",
            password="secret123",
            name="Demo Event User",
        )
        self.workspace = Workspace.objects.create(
            name="Demo Event WS", owner=self.user
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.other_workspace = Workspace.objects.create(
            name="Other WS", owner=self.user
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Annual tech Summit",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.other_event = Event.objects.create(
            workspace=self.other_workspace,
            name="Other Summit",
            owner=self.user,
            start_date="2026-07-01",
            end_date="2026-07-02",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.start = timezone.now().replace(hour=15, minute=0, second=0, microsecond=0)
        self.end = self.start + timedelta(minutes=30)

    def _payload(self, **overrides):
        data = {
            "workspace_id": str(self.workspace.id),
            "lead_name": "Jane Doe",
            "lead_email": "jane@example.com",
            "company": "Acme",
            "event_name": "Demo Session",
            "start_time": self.start.isoformat(),
            "end_time": self.end.isoformat(),
            "mode": "virtual",
            "source": "manual",
        }
        data.update(overrides)
        return data

    def test_create_persists_workspace_event_separately_from_session_title(self):
        response = self.client.post(
            "/api/v1/demo-bookings/create/",
            data=self._payload(workspace_event_id=str(self.event.id)),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        booking = DemoBooking.objects.get(id=response.data["id"])
        self.assertEqual(booking.event_name, "Demo Session")
        self.assertEqual(str(booking.workspace_event_id), str(self.event.id))
        self.assertEqual(booking.workspace_event.name, "Annual tech Summit")
        self.event.refresh_from_db()
        self.assertEqual(Event.objects.filter(workspace=self.workspace).count(), 1)
        self.assertEqual(self.event.name, "Annual tech Summit")

    def test_create_accepts_event_id_alias(self):
        response = self.client.post(
            "/api/v1/demo-bookings/create/",
            data=self._payload(event_id=str(self.event.id)),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        booking = DemoBooking.objects.get(id=response.data["id"])
        self.assertEqual(str(booking.workspace_event_id), str(self.event.id))
        self.assertEqual(booking.event_name, "Demo Session")

    def test_create_rejects_unknown_event(self):
        response = self.client.post(
            "/api/v1/demo-bookings/create/",
            data=self._payload(workspace_event_id=str(uuid.uuid4())),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data.get("code"), "event_not_found")
        self.assertEqual(DemoBooking.objects.count(), 0)

    def test_create_rejects_event_from_other_workspace(self):
        response = self.client.post(
            "/api/v1/demo-bookings/create/",
            data=self._payload(workspace_event_id=str(self.other_event.id)),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data.get("code"), "event_not_found")
        self.assertEqual(DemoBooking.objects.count(), 0)

    def test_create_with_lead_falls_back_to_lead_event(self):
        person = Person.objects.create(
            primary_email="lead-event@example.com",
            full_name="Lead Event",
        )
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            email="lead-event@example.com",
            first_name="Lead",
            last_name="Event",
            source="manual",
        )
        response = self.client.post(
            "/api/v1/demo-bookings/create/",
            data=self._payload(lead_id=str(lead.id)),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        booking = DemoBooking.objects.get(id=response.data["id"])
        self.assertEqual(str(booking.workspace_event_id), str(self.event.id))
        self.assertEqual(booking.event_name, "Demo Session")

    def test_list_keeps_session_title_and_linked_event_separate(self):
        booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Jane Doe",
            lead_email="jane@example.com",
            event_name="Demo Session",
            workspace_event=self.event,
            start_time=self.start,
            end_time=self.end,
            mode="virtual",
            source="manual",
            status="scheduled",
        )
        response = self.client.get(
            "/api/v1/demo-bookings/",
            {"workspace_id": str(self.workspace.id)},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        row = next(item for item in response.data["results"] if item["id"] == str(booking.id))
        self.assertEqual(row["event_name"], "Demo Session")
        self.assertEqual(row["workspace_event"]["id"], str(self.event.id))
        self.assertEqual(row["workspace_event"]["name"], "Annual tech Summit")

    def test_update_workspace_event_does_not_change_session_title_or_event_row(self):
        booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Jane Doe",
            lead_email="jane@example.com",
            event_name="Demo Session",
            start_time=self.start,
            end_time=self.end,
            mode="virtual",
            source="manual",
            status="scheduled",
        )
        second = Event.objects.create(
            workspace=self.workspace,
            name="Partner Expo",
            owner=self.user,
            start_date="2026-08-01",
            end_date="2026-08-02",
        )
        response = self.client.put(
            f"/api/v1/demo-bookings/{booking.id}/update/",
            {
                "workspace_id": str(self.workspace.id),
                "workspace_event_id": str(second.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        booking.refresh_from_db()
        self.assertEqual(booking.event_name, "Demo Session")
        self.assertEqual(str(booking.workspace_event_id), str(second.id))
        self.event.refresh_from_db()
        self.assertEqual(self.event.name, "Annual tech Summit")
        self.assertEqual(Event.objects.filter(id=self.event.id).count(), 1)
