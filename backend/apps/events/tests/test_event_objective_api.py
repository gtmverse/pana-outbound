"""API tests for workspace event objectives."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.objective import EventObjective
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventObjectiveApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="objective-api@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Objective API WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.base_url = f"/api/v1/{self.workspace.id}/event-objectives/"

    def test_create_rejects_duplicate_name(self):
        EventObjective.objects.create(
            workspace=self.workspace,
            name="Testing",
            created_by=self.user,
        )

        response = self.client.post(
            self.base_url,
            {"name": "Testing", "description": "Duplicate"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("name", response.data)
        self.assertIn("already exists", str(response.data["name"][0]).lower())
