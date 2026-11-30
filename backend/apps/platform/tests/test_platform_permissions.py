"""Tests for platform portal permissions (no Django admin / is_superuser coupling)."""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.users.models import User


class PlatformPermissionsTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="editor@example.com",
            name="Editor",
            password="testpass123",
        )
        self.admin_user = User.objects.create_user(
            email="admin@example.com",
            name="Admin",
            password="testpass123",
        )
        PlatformAdmin.objects.create(
            user=self.user,
            role=PlatformAdminRole.EDITOR,
        )
        PlatformAdmin.objects.create(
            user=self.admin_user,
            role=PlatformAdminRole.ADMIN,
        )

    def test_unauthenticated_cannot_access_platform(self):
        response = self.client.get("/api/v1/platform/me/")
        self.assertEqual(response.status_code, 401)

    def test_regular_user_denied(self):
        outsider = User.objects.create_user(
            email="outsider@example.com",
            name="Outsider",
            password="testpass123",
        )
        self.client.force_authenticate(user=outsider)
        response = self.client.get("/api/v1/platform/me/")
        self.assertEqual(response.status_code, 403)

    @override_settings(PLATFORM_ADMIN_EMAILS="bootstrap@example.com")
    def test_env_bootstrap_grants_access(self):
        bootstrap = User.objects.create_user(
            email="bootstrap@example.com",
            name="Bootstrap",
            password="testpass123",
        )
        self.client.force_authenticate(user=bootstrap)
        response = self.client.get("/api/v1/platform/me/")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["has_access"])
        self.assertEqual(response.data["role"], PlatformAdminRole.ADMIN)

    def test_editor_can_list_directory(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.get("/api/v1/platform/event-directory/")
        self.assertEqual(response.status_code, 200)

    def test_editor_cannot_manage_admins(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.get("/api/v1/platform/admins/")
        self.assertEqual(response.status_code, 403)

    def test_admin_can_manage_admins(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get("/api/v1/platform/admins/")
        self.assertEqual(response.status_code, 200)

    @override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=False)
    def test_portal_disabled(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.get("/api/v1/platform/me/")
        self.assertEqual(response.status_code, 403)
