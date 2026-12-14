"""Invite API seat-limit enforcement.

Pay as you go has no seat cap; a contract cap set by plan override is enforced.
"""

from unittest.mock import patch

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing.models import WorkspacePlanOverride
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership


@override_settings(RESEND_API_KEY="re_test_key", PLAN_ENFORCEMENT_MODE="hard")
class InviteSeatLimitTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email="owner@seatlimit.com",
            password="SecurePass123!",
            name="Owner",
        )
        self.workspace = Workspace.objects.create(
            name="Seat Limit Co",
            owner=self.owner,
            plan_tier="free",
            plan_segment="team",
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role="admin",
            is_active=True,
        )
        self.seat_cap = WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            limit_overrides={"seats": 1},
        )
        self.client.force_authenticate(user=self.owner)

    def _invite(self, email):
        return self.client.post(
            "/api/v1/workspaces/members/invite/",
            {
                "workspace_id": str(self.workspace.id),
                "email": email,
                "role": "viewer",
            },
            format="json",
        )

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_invite_rejected_once_the_single_seat_is_taken(self, mock_send):
        response = self._invite("second@seatlimit.com")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["code"], "quota_exceeded")
        self.assertEqual(response.data["limit"], 1)
        self.assertEqual(response.data["used"], 1)
        mock_send.assert_not_called()
        self.assertFalse(
            WorkspaceMembership.objects.filter(
                workspace=self.workspace,
                invited_email="second@seatlimit.com",
            ).exists()
        )

    @patch(
        "apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation",
        return_value={"id": "email-1"},
    )
    def test_invite_allowed_without_a_seat_cap(self, mock_send):
        self.seat_cap.delete()

        response = self._invite("second@seatlimit.com")

        self.assertIn(response.status_code, (200, 201), response.data)
        mock_send.assert_called_once()
        self.assertTrue(
            WorkspaceMembership.objects.filter(
                workspace=self.workspace,
                invited_email="second@seatlimit.com",
            ).exists()
        )
