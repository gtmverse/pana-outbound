"""Business card updates must not allow reassigning ownership via writable user field."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.users.models import BusinessCard
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class BusinessCardIdorTests(TestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(
            email="usera@example.com",
            password="testpass123",
            name="User A",
        )
        self.user_b = User.objects.create_user(
            email="userb@example.com",
            password="testpass123",
            name="User B",
        )
        self.workspace = Workspace.objects.create(name="Test Workspace")
        for user, role in ((self.user_a, "member"), (self.user_b, "member")):
            WorkspaceMembership.objects.create(
                workspace=self.workspace,
                user=user,
                role=role,
                is_active=True,
            )
        # Active workspace for user_a (first membership wins in view logic)
        self.card = BusinessCard.objects.create(
            user=self.user_a,
            workspace=self.workspace,
            full_name="User A",
            work_email="usera@example.com",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user_a)
        self.self_url = "/api/v1/users/business-card/"
        self.detail_url = (
            f"/api/v1/users/workspaces/{self.workspace.id}/"
            f"business-cards/{self.card.id}/"
        )

    def test_patch_self_endpoint_cannot_reassign_user(self):
        response = self.client.patch(
            self.self_url,
            {"user": str(self.user_b.id), "full_name": "Hijacked"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.card.refresh_from_db()
        self.assertEqual(self.card.user_id, self.user_a.id)
        self.assertEqual(self.card.full_name, "Hijacked")

    def test_patch_detail_endpoint_cannot_reassign_user(self):
        response = self.client.patch(
            self.detail_url,
            {"user": str(self.user_b.id), "full_name": "Still Mine"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.card.refresh_from_db()
        self.assertEqual(self.card.user_id, self.user_a.id)
        self.assertEqual(self.card.full_name, "Still Mine")
