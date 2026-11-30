"""Demo booking detail resolves workspace from query param (multi-workspace users)."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models.booking import DemoBooking
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DemoBookingWorkspaceScopeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="demo-scope@example.com",
            password="testpass123",
        )
        self.workspace_a = Workspace.objects.create(name="Workspace A")
        self.workspace_b = Workspace.objects.create(name="Workspace B")
        for ws in (self.workspace_a, self.workspace_b):
            WorkspaceMembership.objects.create(
                workspace=ws,
                user=self.user,
                role="admin",
                is_active=True,
            )

        now = timezone.now()
        self.booking_in_b = DemoBooking.objects.create(
            workspace=self.workspace_b,
            lead_name="Prospect B",
            lead_email="prospect-b@example.com",
            start_time=now + timedelta(days=1),
            end_time=now + timedelta(days=1, hours=1),
            source="manual",
            status="scheduled",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.detail_url = f"/api/v1/demo-bookings/{self.booking_in_b.id}/"

    def test_get_detail_without_workspace_id_uses_active_workspace(self):
        """Without workspace_id, falls back to newest membership workspace."""
        response = self.client.get(self.detail_url)
        # Newest membership is workspace_b (created second) — booking should be found.
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["id"], str(self.booking_in_b.id))

    def test_get_detail_with_workspace_id_finds_booking(self):
        response = self.client.get(
            self.detail_url,
            {"workspace_id": str(self.workspace_b.id)},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["lead_email"], "prospect-b@example.com")

    def test_get_detail_wrong_workspace_returns_404(self):
        response = self.client.get(
            self.detail_url,
            {"workspace_id": str(self.workspace_a.id)},
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(response.data["error"], "Booking not found")
