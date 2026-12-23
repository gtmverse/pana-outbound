from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.users.models import User
from apps.users.serializers.user_serializers import LoginErrorCode
from apps.workspaces.models import Workspace
from apps.workspaces.services.workspace_provision import provision_workspace_for_user


# Login/signup are rate limited per IP (5/min). With a real cache (Redis in CI),
# earlier tests from the same IP use up the allowance and these get 429.
@override_settings(RATELIMIT_ENABLE=False)
class LoginWorkspacePayloadTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = "/api/v1/users/auth/login/"
        self.user = User.objects.create_user(
            email="login@acme.com",
            password="SecurePass123!",
            name="Login User",
        )
        provision_workspace_for_user(self.user, "Acme Corp")

    def test_login_includes_workspace_payload(self):
        response = self.client.post(
            self.url,
            {"email": "login@acme.com", "password": "SecurePass123!"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("active_workspace", response.data)
        self.assertIn("memberships", response.data)
        self.assertEqual(response.data["active_workspace"]["name"], "Acme Corp")
        self.assertEqual(len(response.data["memberships"]), 1)
        self.assertEqual(Workspace.objects.filter(owner=self.user).count(), 1)

    def test_login_unknown_email_returns_specific_message(self):
        response = self.client.post(
            self.url,
            {"email": "missing@acme.com", "password": "SecurePass123!"},
            format="json",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["code"], LoginErrorCode.USER_NOT_FOUND)
        self.assertIn("Contact support", response.data["error"])

    def test_login_wrong_password_returns_invalid_credentials_code(self):
        response = self.client.post(
            self.url,
            {"email": "login@acme.com", "password": "WrongPassword123!"},
            format="json",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["code"], LoginErrorCode.INVALID_CREDENTIALS)
        self.assertEqual(response.data["error"], "Invalid email or password.")

    def test_login_disabled_account_returns_account_disabled_code(self):
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])

        response = self.client.post(
            self.url,
            {"email": "login@acme.com", "password": "SecurePass123!"},
            format="json",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["code"], LoginErrorCode.ACCOUNT_DISABLED)
        self.assertEqual(response.data["error"], "User account is disabled.")

    def test_login_scheduled_deletion_returns_scheduled_deletion_code(self):
        self.user.deletion_scheduled_at = timezone.now() + timedelta(days=7)
        self.user.is_active = False
        self.user.save(update_fields=["deletion_scheduled_at", "is_active"])

        response = self.client.post(
            self.url,
            {"email": "login@acme.com", "password": "SecurePass123!"},
            format="json",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["code"], LoginErrorCode.ACCOUNT_SCHEDULED_FOR_DELETION)
        self.assertIn("scheduled for deletion", response.data["error"])

    def test_login_missing_credentials_returns_missing_credentials_code(self):
        response = self.client.post(self.url, {"email": "login@acme.com"}, format="json")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["code"], LoginErrorCode.MISSING_CREDENTIALS)
        self.assertEqual(response.data["error"], 'Must include "email" and "password".')
