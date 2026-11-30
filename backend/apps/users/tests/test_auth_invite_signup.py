import uuid

from django.test import TestCase
from rest_framework.test import APIClient

from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.services.workspace_provision import provision_workspace_for_user


class SignupWithInviteTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = "/api/v1/users/auth/invite/signup/"
        self.owner = User.objects.create_user(
            email="owner@acme.com",
            password="SecurePass123!",
            name="Owner",
        )
        self.workspace, _ = provision_workspace_for_user(self.owner, "Acme Corp")
        # Team plan: the owner isn't holding the only seat, so the invite can be
        # accepted (seats are checked on acceptance).
        self.workspace.plan_tier = "team_professional"
        self.workspace.plan_segment = "team"
        self.workspace.save(update_fields=["plan_tier", "plan_segment"])
        self.invite_token = uuid.uuid4()
        self.invited_email = "invitee@acme.com"
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            invited_email=self.invited_email,
            role="member",
            invite_token=self.invite_token,
            invited_by=self.owner,
            is_active=False,
        )

    def test_signup_with_invite_does_not_require_company_name(self):
        response = self.client.post(
            self.url,
            {
                "token": str(self.invite_token),
                "name": "Invited User",
                "password": "SecurePass123!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["workspace_name"], "Acme Corp")

        user = User.objects.get(email=self.invited_email)
        self.assertEqual(user.metadata.get("company"), "Acme Corp")

        membership = WorkspaceMembership.objects.get(workspace=self.workspace, user=user)
        self.assertTrue(membership.is_active)
        self.assertIsNone(membership.invite_token)
