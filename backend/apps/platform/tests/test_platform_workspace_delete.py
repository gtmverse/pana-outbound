"""Tests for platform-admin workspace hard delete."""

from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.services.workspace_deletion import PLATFORM_WORKSPACE_DELETE_CONFIRM


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class PlatformWorkspaceDeleteTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            email="platform-admin@example.com",
            name="Platform Admin",
            password="testpass123",
        )
        self.editor = User.objects.create_user(
            email="platform-editor@example.com",
            name="Platform Editor",
            password="testpass123",
        )
        self.owner = User.objects.create_user(
            email="owner@example.com",
            name="Owner",
            password="testpass123",
        )
        PlatformAdmin.objects.create(user=self.admin, role=PlatformAdminRole.ADMIN)
        PlatformAdmin.objects.create(user=self.editor, role=PlatformAdminRole.EDITOR)
        self.workspace = Workspace.objects.create(
            name="Delete Me Corp",
            owner=self.owner,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role="admin",
            is_active=True,
            joined_at=timezone.now(),
        )

    def test_preview_requires_admin_role(self):
        self.client.force_authenticate(user=self.editor)
        response = self.client.get(
            f"/api/v1/platform/workspaces/{self.workspace.id}/delete/preview/",
        )
        self.assertEqual(response.status_code, 403)

    def test_preview_returns_summary(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(
            f"/api/v1/platform/workspaces/{self.workspace.id}/delete/preview/",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["workspace_name"], "Delete Me Corp")
        self.assertEqual(
            response.data["confirm_phrase"],
            PLATFORM_WORKSPACE_DELETE_CONFIRM,
        )
        self.assertEqual(response.data["member_count"], 1)

    @patch("apps.workspaces.services.workspace_deletion_email.notify_workspace_deleted")
    @patch("apps.workspaces.services.workspace_deletion._cancel_stripe", return_value=True)
    def test_delete_requires_double_confirmation(self, _cancel, _notify):
        self.client.force_authenticate(user=self.admin)
        workspace_id = self.workspace.id

        bad_name = self.client.post(
            f"/api/v1/platform/workspaces/{workspace_id}/delete/",
            {
                "confirmation_name": "Wrong Name",
                "confirm": PLATFORM_WORKSPACE_DELETE_CONFIRM,
            },
            format="json",
        )
        self.assertEqual(bad_name.status_code, 400)
        self.assertTrue(Workspace.objects.filter(id=workspace_id).exists())

        bad_phrase = self.client.post(
            f"/api/v1/platform/workspaces/{workspace_id}/delete/",
            {
                "confirmation_name": "Delete Me Corp",
                "confirm": "DELETE",
            },
            format="json",
        )
        self.assertEqual(bad_phrase.status_code, 400)
        self.assertTrue(Workspace.objects.filter(id=workspace_id).exists())

        ok = self.client.post(
            f"/api/v1/platform/workspaces/{workspace_id}/delete/",
            {
                "confirmation_name": "Delete Me Corp",
                "confirm": PLATFORM_WORKSPACE_DELETE_CONFIRM,
            },
            format="json",
        )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.data["workspace_name"], "Delete Me Corp")
        self.assertFalse(Workspace.objects.filter(id=workspace_id).exists())

    def test_editor_cannot_delete(self):
        self.client.force_authenticate(user=self.editor)
        response = self.client.post(
            f"/api/v1/platform/workspaces/{self.workspace.id}/delete/",
            {
                "confirmation_name": "Delete Me Corp",
                "confirm": PLATFORM_WORKSPACE_DELETE_CONFIRM,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertTrue(Workspace.objects.filter(id=self.workspace.id).exists())
