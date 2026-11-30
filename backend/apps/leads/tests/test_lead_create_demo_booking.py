"""Optional nested demo_booking on single lead create (mobile)."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import DemoBooking, Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadCreateWithDemoBookingTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="lead-demo-create@test.com",
            password="secret123",
            name="Rep User",
        )
        self.workspace = Workspace.objects.create(name="Lead+Demo WS", owner=self.user)
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit 2026",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"
        self.start = timezone.now().replace(hour=15, minute=0, second=0, microsecond=0)
        self.end = self.start + timezone.timedelta(minutes=30)

    def _demo_payload(self, **overrides):
        data = {
            "start_time": self.start.isoformat(),
            "end_time": self.end.isoformat(),
            "timezone": "UTC",
            "mode": "virtual",
            "notes": "Booth demo",
        }
        data.update(overrides)
        return data

    def test_create_lead_without_demo_booking_unchanged(self):
        response = self.client.post(
            self.url,
            {
                "email": "plain@example.com",
                "first_name": "Plain",
                "last_name": "Lead",
                "company": "Acme",
                "event": str(self.event.id),
                "source": "manual",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertNotIn("demo_booking", response.data)
        self.assertEqual(DemoBooking.objects.count(), 0)

    def test_create_lead_with_optional_demo_booking(self):
        response = self.client.post(
            self.url,
            {
                "email": "with-demo@example.com",
                "first_name": "Jane",
                "last_name": "Doe",
                "company": "Acme",
                "event": str(self.event.id),
                "source": "manual",
                "demo_booking": self._demo_payload(),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIn("demo_booking", response.data)
        booking_data = response.data["demo_booking"]
        self.assertTrue(booking_data["id"])
        self.assertEqual(booking_data["mode"], "virtual")
        self.assertEqual(booking_data["notes"], "Booth demo")
        self.assertEqual(
            booking_data["workspace_event_id"],
            str(self.event.id),
        )

        lead = Lead.objects.get(id=response.data["id"])
        self.assertEqual(lead.source, "manual")
        self.assertEqual(lead.demo_booking_id, booking_data["id"])

        booking = DemoBooking.objects.get(id=booking_data["id"])
        self.assertEqual(booking.lead_id, lead.id)
        self.assertEqual(booking.lead_email, "with-demo@example.com")
        self.assertEqual(booking.company, "Acme")
        self.assertEqual(str(booking.workspace_event_id), str(self.event.id))

        self.assertTrue(
            LeadActivity.objects.filter(
                lead=lead, action="demo_booking_created"
            ).exists()
        )

    def test_invalid_demo_booking_does_not_create_lead(self):
        response = self.client.post(
            self.url,
            {
                "email": "bad-demo@example.com",
                "first_name": "Bad",
                "last_name": "Demo",
                "company": "Acme",
                "event": str(self.event.id),
                "demo_booking": {
                    "start_time": self.end.isoformat(),
                    "end_time": self.start.isoformat(),
                },
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Lead.objects.filter(email="bad-demo@example.com").count(), 0)
        self.assertEqual(DemoBooking.objects.count(), 0)

    def test_overlap_rejects_before_lead_create(self):
        DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Existing",
            lead_email="existing@example.com",
            start_time=self.start,
            end_time=self.end,
            mode="google_meet",
            source="manual",
            status="scheduled",
        )
        response = self.client.post(
            self.url,
            {
                "email": "overlap@example.com",
                "first_name": "Over",
                "last_name": "Lap",
                "company": "Acme",
                "event": str(self.event.id),
                "demo_booking": self._demo_payload(mode="google_meet"),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(response.data.get("code"), "demo_booking_time_overlap")
        self.assertEqual(Lead.objects.filter(email="overlap@example.com").count(), 0)

    def test_recapture_still_creates_demo_booking(self):
        person = Person.objects.create(
            primary_email="recap@example.com",
            full_name="Recap Lead",
        )
        existing = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            email="recap@example.com",
            first_name="Recap",
            last_name="Lead",
            company="Old Co",
            source="manual",
            captured_by=self.user,
        )
        response = self.client.post(
            self.url,
            {
                "email": "recap@example.com",
                "first_name": "Recap",
                "last_name": "lead",
                "company": "old co",
                "event": str(self.event.id),
                "demo_booking": self._demo_payload(),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data.get("recaptured"))
        self.assertIn("demo_booking", response.data)
        existing.refresh_from_db()
        self.assertEqual(existing.last_name, "Lead")
        self.assertEqual(existing.company, "Old Co")
        self.assertEqual(existing.source, "manual")
        self.assertEqual(DemoBooking.objects.filter(lead=existing).count(), 1)

    def test_demo_booking_non_object_rejected(self):
        response = self.client.post(
            self.url,
            {
                "email": "bad-type@example.com",
                "first_name": "Bad",
                "last_name": "Type",
                "demo_booking": "not-an-object",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data.get("code"), "invalid_demo_booking")
