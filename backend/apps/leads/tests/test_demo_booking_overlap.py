"""Tests for demo booking time overlap detection."""

import uuid

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.leads.models import DemoBooking, Lead, Person
from apps.leads.services.demo_booking_overlap import (
    find_overlapping_demo_booking,
    overlap_conflict_payload,
    should_check_demo_booking_overlap,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DemoBookingOverlapServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="overlap@test.com", password="secret123", name="Overlap User"
        )
        self.workspace = Workspace.objects.create(name="Overlap WS", owner=self.user)
        self.start = timezone.now().replace(hour=10, minute=0, second=0, microsecond=0)
        self.end = self.start + timezone.timedelta(minutes=30)

    def _create_booking(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "lead_name": "Jane Doe",
            "lead_email": "jane@example.com",
            "start_time": self.start,
            "end_time": self.end,
            "mode": "google_meet",
            "source": "manual",
            "status": "scheduled",
        }
        defaults.update(kwargs)
        return DemoBooking.objects.create(**defaults)

    def test_should_skip_calendly_mode(self):
        self.assertFalse(
            should_check_demo_booking_overlap(mode="calendly", source="calendly")
        )

    def test_should_check_google_meet(self):
        self.assertTrue(
            should_check_demo_booking_overlap(mode="google_meet", source="manual")
        )

    def test_finds_overlapping_booking(self):
        existing = self._create_booking()
        conflict = find_overlapping_demo_booking(
            self.workspace,
            self.start + timezone.timedelta(minutes=10),
            self.end + timezone.timedelta(minutes=10),
        )
        self.assertEqual(conflict.id, existing.id)

    def test_ignores_cancelled_booking(self):
        self._create_booking(status="cancelled")
        conflict = find_overlapping_demo_booking(
            self.workspace,
            self.start,
            self.end,
        )
        self.assertIsNone(conflict)

    def test_ignores_no_show_and_attended_bookings(self):
        self._create_booking(status="no-show")
        self.assertIsNone(
            find_overlapping_demo_booking(self.workspace, self.start, self.end)
        )
        DemoBooking.objects.all().delete()
        self._create_booking(status="completed")
        self.assertIsNone(
            find_overlapping_demo_booking(self.workspace, self.start, self.end)
        )

    def test_excludes_current_booking_on_update(self):
        existing = self._create_booking()
        conflict = find_overlapping_demo_booking(
            self.workspace,
            self.start,
            self.end,
            exclude_booking_id=existing.id,
        )
        self.assertIsNone(conflict)

    def test_non_overlapping_times_return_none(self):
        self._create_booking()
        later_start = self.end + timezone.timedelta(minutes=15)
        conflict = find_overlapping_demo_booking(
            self.workspace,
            later_start,
            later_start + timezone.timedelta(minutes=30),
        )
        self.assertIsNone(conflict)

    def test_overlap_payload_uses_rep_name_not_get_full_name(self):
        """Custom User has `name`, not AbstractUser.get_full_name — must not 500."""
        existing = self._create_booking(rep=self.user)
        payload = overlap_conflict_payload(existing)
        self.assertEqual(payload["code"], "demo_booking_time_overlap")
        self.assertEqual(payload["conflict"]["sales_rep"], "Overlap User")


class CreateDemoBookingOverlapApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="api-overlap@test.com", password="secret123", name="API Overlap"
        )
        self.workspace = Workspace.objects.create(name="API Overlap WS", owner=self.user)
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role="admin",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.start = timezone.now().replace(hour=14, minute=0, second=0, microsecond=0)
        self.end = self.start + timezone.timedelta(minutes=30)

    def _payload(self, **overrides):
        data = {
            "workspace_id": str(self.workspace.id),
            "lead_name": "Lead One",
            "lead_email": "lead1@example.com",
            "start_time": self.start.isoformat(),
            "end_time": self.end.isoformat(),
            "mode": "google_meet",
            "source": "manual",
        }
        data.update(overrides)
        return data

    def test_create_rejects_overlapping_google_meet_demo(self):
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
            "/api/v1/demo-bookings/create/",
            data=self._payload(),
            format="json",
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["code"], "demo_booking_time_overlap")

    def test_create_overlap_with_rep_returns_409_not_500(self):
        DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Existing",
            lead_email="existing@example.com",
            start_time=self.start,
            end_time=self.end,
            mode="google_meet",
            source="manual",
            status="scheduled",
            rep=self.user,
        )
        response = self.client.post(
            "/api/v1/demo-bookings/create/",
            data=self._payload(),
            format="json",
        )
        self.assertEqual(response.status_code, 409)
        body = response.json()
        self.assertEqual(body["code"], "demo_booking_time_overlap")
        self.assertEqual(body["conflict"]["sales_rep"], "API Overlap")

    def test_create_allows_calendly_source_without_overlap_check(self):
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
            "/api/v1/demo-bookings/create/",
            data=self._payload(mode="calendly", source="calendly"),
            format="json",
        )
        self.assertEqual(response.status_code, 201)

    def test_check_overlap_returns_available(self):
        response = self.client.post(
            "/api/v1/demo-bookings/check-overlap/",
            data={
                "workspace_id": str(self.workspace.id),
                "start_time": self.start.isoformat(),
                "end_time": self.end.isoformat(),
                "mode": "microsoft_teams",
                "source": "manual",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json().get("available"))

    def test_check_overlap_returns_409_on_conflict(self):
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
            "/api/v1/demo-bookings/check-overlap/",
            data={
                "workspace_id": str(self.workspace.id),
                "start_time": self.start.isoformat(),
                "end_time": self.end.isoformat(),
                "mode": "microsoft_teams",
                "source": "manual",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["code"], "demo_booking_time_overlap")

    def test_status_only_update_allows_when_slot_overlaps_another(self):
        """Changing outcome (e.g. Attended) must not run the slot overlap gate."""
        DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Other",
            lead_email="other@example.com",
            start_time=self.start,
            end_time=self.end,
            mode="google_meet",
            source="manual",
            status="scheduled",
        )
        target = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Target",
            lead_email="target@example.com",
            start_time=self.start,
            end_time=self.end,
            mode="google_meet",
            source="manual",
            status="scheduled",
        )
        response = self.client.put(
            f"/api/v1/demo-bookings/{target.id}/update/",
            data={
                "workspace_id": str(self.workspace.id),
                "status": "completed",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        target.refresh_from_db()
        self.assertEqual(target.status, "completed")

    def test_create_ignores_stale_person_id(self):
        stale_person_id = str(uuid.uuid4())
        response = self.client.post(
            "/api/v1/demo-bookings/create/",
            data=self._payload(person_id=stale_person_id),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        booking = DemoBooking.objects.get(id=response.json()["id"])
        self.assertIsNone(booking.person_id)

    def test_create_uses_lead_person_when_client_person_stale(self):
        person = Person.objects.create(
            primary_email="real@example.com",
            full_name="Real Person",
        )
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email="real@example.com",
            first_name="Real",
            last_name="Person",
            source="manual",
        )
        response = self.client.post(
            "/api/v1/demo-bookings/create/",
            data=self._payload(
                lead_id=str(lead.id),
                person_id=str(uuid.uuid4()),
                lead_name="Real Person",
                lead_email="real@example.com",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        booking = DemoBooking.objects.get(id=response.json()["id"])
        self.assertEqual(booking.person_id, person.id)
        self.assertEqual(booking.lead_id, lead.id)
