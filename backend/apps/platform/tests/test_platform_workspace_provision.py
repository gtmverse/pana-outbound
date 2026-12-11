"""Tests for platform-admin customer workspace provisioning."""

import uuid
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.billing.entitlements import count_seats
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.services.workspace_provision import (
    PROVISIONED_OWNER_EMAIL_KEY,
    apply_provisioned_owner_on_accept,
    provision_workspace_for_customer,
)
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership


@override_settings(RESEND_API_KEY="re_test_key")
class PlatformWorkspaceProvisionTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.manager = User.objects.create_user(
            email="onboarding@example.com",
            name="Onboarding Manager",
            password="testpass123",
        )
        self.viewer = User.objects.create_user(
            email="viewer@example.com",
            name="Viewer",
            password="testpass123",
        )
        PlatformAdmin.objects.create(
            user=self.manager,
            role=PlatformAdminRole.EDITOR,
        )
        PlatformAdmin.objects.create(
            user=self.viewer,
            role=PlatformAdminRole.VIEWER,
        )

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_provision_creates_workspace_without_invite(self, mock_send):
        result = provision_workspace_for_customer(
            platform_admin_user=self.manager,
            workspace_name="Setup First Corp",
        )

        workspace = Workspace.objects.get(id=result["workspace_id"])
        self.assertEqual(workspace.name, "Setup First Corp")
        self.assertIsNone(workspace.owner_id)
        self.assertNotIn(PROVISIONED_OWNER_EMAIL_KEY, workspace.metadata or {})
        self.assertTrue(result["invite_sent"] is False)
        self.assertIsNone(result["invite"])

        WorkspaceMembership.objects.get(workspace=workspace, user=self.manager)
        self.assertFalse(
            WorkspaceMembership.objects.filter(
                workspace=workspace,
                invite_token__isnull=False,
            ).exists()
        )
        mock_send.assert_not_called()

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_provision_api_creates_workspace_without_email(self, mock_send):
        self.client.force_authenticate(user=self.manager)

        response = self.client.post(
            "/api/v1/platform/workspaces/provision/",
            {"workspace_name": "No Email Inc"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["workspace_name"], "No Email Inc")
        self.assertIsNone(response.data["owner_email"])
        self.assertFalse(response.data["invite_sent"])
        mock_send.assert_not_called()

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_later_team_invite_assigns_provisioned_owner(self, mock_send):
        mock_send.return_value = {"id": "email-1"}

        result = provision_workspace_for_customer(
            platform_admin_user=self.manager,
            workspace_name="Later Invite Co",
        )
        workspace = Workspace.objects.get(id=result["workspace_id"])

        self.client.force_authenticate(user=self.manager)
        response = self.client.post(
            "/api/v1/workspaces/members/invite/",
            {
                "workspace_id": str(workspace.id),
                "email": "customer@later.com",
                "role": "admin",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)

        workspace.refresh_from_db()
        self.assertEqual(
            workspace.metadata[PROVISIONED_OWNER_EMAIL_KEY],
            "customer@later.com",
        )

        invite = WorkspaceMembership.objects.get(
            workspace=workspace,
            invited_email="customer@later.com",
        )
        customer = User.objects.create_user(
            email="customer@later.com",
            password="SecurePass123!",
            name="Customer",
        )
        self.client.force_authenticate(user=customer)
        accept = self.client.post(
            "/api/v1/users/auth/invite/accept/",
            {"token": str(invite.invite_token)},
            format="json",
        )
        self.assertEqual(accept.status_code, 200)
        workspace.refresh_from_db()
        self.assertEqual(workspace.owner_id, customer.id)

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_provision_creates_workspace_and_invites_customer(self, mock_send):
        mock_send.return_value = {"id": "email-1"}

        result = provision_workspace_for_customer(
            platform_admin_user=self.manager,
            workspace_name="Acme Corp",
            owner_email="customer@acme.com",
        )

        workspace = Workspace.objects.get(id=result["workspace_id"])
        self.assertEqual(workspace.name, "Acme Corp")
        self.assertIsNone(workspace.owner_id)
        self.assertEqual(
            workspace.metadata[PROVISIONED_OWNER_EMAIL_KEY],
            "customer@acme.com",
        )

        manager_membership = WorkspaceMembership.objects.get(
            workspace=workspace,
            user=self.manager,
        )
        self.assertTrue(manager_membership.is_active)
        self.assertEqual(manager_membership.role, "admin")

        invite = WorkspaceMembership.objects.get(
            workspace=workspace,
            invited_email="customer@acme.com",
        )
        self.assertFalse(invite.is_active)
        self.assertEqual(invite.role, "admin")
        self.assertTrue(result["invite_sent"])
        mock_send.assert_called_once()

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_platform_admin_does_not_consume_a_customer_seat(self, mock_send):
        mock_send.return_value = {"id": "email-1"}

        result = provision_workspace_for_customer(
            platform_admin_user=self.manager,
            workspace_name="Seat Count Corp",
            owner_email="customer@seats.com",
        )
        workspace = Workspace.objects.get(id=result["workspace_id"])

        # Manager + customer invite exist, but the manager is not billable and
        # the unaccepted invite does not hold a seat yet.
        self.assertEqual(workspace.memberships.count(), 2)
        self.assertEqual(count_seats(workspace), 0)

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_provision_api_requires_editor_role(self, mock_send):
        mock_send.return_value = {"id": "email-1"}

        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            "/api/v1/platform/workspaces/provision/",
            {
                "workspace_name": "Blocked Corp",
                "owner_email": "blocked@acme.com",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 403)

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_provision_api_creates_workspace(self, mock_send):
        mock_send.return_value = {"id": "email-1"}
        self.client.force_authenticate(user=self.manager)

        response = self.client.post(
            "/api/v1/platform/workspaces/provision/",
            {
                "workspace_name": "Beta Inc",
                "owner_email": "owner@beta.com",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["workspace_name"], "Beta Inc")
        self.assertEqual(response.data["owner_email"], "owner@beta.com")
        self.assertTrue(response.data["invite_sent"])

    def test_apply_provisioned_owner_on_accept_sets_owner(self):
        workspace = Workspace.objects.create(
            name="Gamma LLC",
            owner=None,
            metadata={PROVISIONED_OWNER_EMAIL_KEY: "owner@gamma.com"},
        )
        customer = User.objects.create_user(
            email="owner@gamma.com",
            password="testpass123",
        )

        applied = apply_provisioned_owner_on_accept(workspace, customer)

        workspace.refresh_from_db()
        self.assertTrue(applied)
        self.assertEqual(workspace.owner_id, customer.id)

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_accept_invite_assigns_provisioned_owner(self, mock_send):
        mock_send.return_value = {"id": "email-1"}
        provision_workspace_for_customer(
            platform_admin_user=self.manager,
            workspace_name="Delta Co",
            owner_email="ceo@delta.com",
        )
        workspace = Workspace.objects.get(name="Delta Co")
        invite = WorkspaceMembership.objects.get(
            workspace=workspace,
            invited_email="ceo@delta.com",
        )

        customer = User.objects.create_user(
            email="ceo@delta.com",
            password="SecurePass123!",
            name="CEO",
        )
        self.client.force_authenticate(user=customer)
        response = self.client.post(
            "/api/v1/users/auth/invite/accept/",
            {"token": str(invite.invite_token)},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        workspace.refresh_from_db()
        self.assertEqual(workspace.owner_id, customer.id)

    def test_leave_workspace_allows_non_owner(self):
        workspace = Workspace.objects.create(
            name="Epsilon",
            owner=None,
            metadata={PROVISIONED_OWNER_EMAIL_KEY: "owner@epsilon.com"},
        )
        WorkspaceMembership.objects.create(
            workspace=workspace,
            user=self.manager,
            role="admin",
            is_active=True,
        )

        self.client.force_authenticate(user=self.manager)
        response = self.client.post(
            f"/api/v1/workspaces/{workspace.id}/leave/",
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertFalse(
            WorkspaceMembership.objects.filter(
                workspace=workspace,
                user=self.manager,
            ).exists()
        )

    def test_leave_workspace_blocks_owner(self):
        workspace = Workspace.objects.create(
            name="Zeta",
            owner=self.manager,
        )
        WorkspaceMembership.objects.create(
            workspace=workspace,
            user=self.manager,
            role="admin",
            is_active=True,
        )

        self.client.force_authenticate(user=self.manager)
        response = self.client.post(
            f"/api/v1/workspaces/{workspace.id}/leave/",
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("owner", response.data["error"].lower())

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_team_provision_starts_professional_trial(self, mock_send):
        mock_send.return_value = {"id": "email-1"}
        from apps.billing.entitlements.resolver import resolve_workspace_plan_tier
        from apps.billing.models import WorkspacePlanOverride

        result = provision_workspace_for_customer(
            platform_admin_user=self.manager,
            workspace_name="Trial Corp",
            owner_email="customer@trialcorp.com",
            plan_segment="team",
        )

        self.assertTrue(result["invite_sent"])
        workspace = Workspace.objects.get(id=result["workspace_id"])
        self.assertEqual(workspace.plan_segment, "team")
        self.assertEqual(workspace.metadata.get("plan_segment"), "team")
        override = WorkspacePlanOverride.objects.get(workspace=workspace)
        self.assertEqual(override.effective_plan_tier, "team_professional")
        days_left = (override.expires_at - timezone.now()).days
        self.assertIn(days_left, (13, 14))
        self.assertEqual(resolve_workspace_plan_tier(workspace), "team_professional")

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_provision_without_segment_has_no_trial(self, mock_send):
        from apps.billing.models import WorkspacePlanOverride

        result = provision_workspace_for_customer(
            platform_admin_user=self.manager,
            workspace_name="Plain Corp",
        )

        self.assertFalse(
            WorkspacePlanOverride.objects.filter(
                workspace_id=result["workspace_id"]
            ).exists()
        )

    @patch("apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation")
    def test_provision_api_team_segment_starts_trial(self, mock_send):
        from apps.billing.models import WorkspacePlanOverride

        self.client.force_authenticate(user=self.manager)
        response = self.client.post(
            "/api/v1/platform/workspaces/provision/",
            {"workspace_name": "Api Trial Corp", "plan_segment": "team"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            WorkspacePlanOverride.objects.filter(
                workspace_id=response.data["workspace_id"],
                effective_plan_tier="team_professional",
            ).exists()
        )
