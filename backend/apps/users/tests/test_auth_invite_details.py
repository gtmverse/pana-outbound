"""Tests for invitation details and error codes."""

import uuid

from django.test import TestCase
from rest_framework.test import APIClient

from apps.users.models import User
from apps.users.services.invite_errors import InviteErrorCode
from apps.workspaces.models import Workspace, WorkspaceMembership


class InviteDetailsTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email="owner@invite-test.com",
            password="secret123",
            name="Owner",
        )
        self.workspace = Workspace.objects.create(
            name="Invite Test WS",
            owner=self.owner,
        )
        self.invite_token = uuid.uuid4()
        self.invited_email = "invitee@invite-test.com"
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            invited_email=self.invited_email,
            role="admin",
            invite_token=self.invite_token,
            invited_by=self.owner,
            is_active=False,
        )

    def test_missing_token_returns_code(self):
        response = self.client.get("/api/v1/users/auth/invite/details/")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], InviteErrorCode.TOKEN_REQUIRED)

    def test_invalid_token_returns_not_found_code(self):
        response = self.client.get(
            "/api/v1/users/auth/invite/details/",
            {"token": str(uuid.uuid4())},
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data["code"], InviteErrorCode.NOT_FOUND)

    def test_valid_token_returns_details(self):
        response = self.client.get(
            "/api/v1/users/auth/invite/details/",
            {"token": str(self.invite_token)},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["workspace_name"], "Invite Test WS")
        self.assertEqual(response.data["invited_email"], self.invited_email)

    def test_invalid_token_returns_not_found_code(self):
        response = self.client.get(
            "/api/v1/users/auth/invite/details/",
            {"token": "d52912ac-1a58-483b-88b0-5d3583bc52610"},
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data["code"], InviteErrorCode.NOT_FOUND)

    def test_accept_used_token_returns_already_used_code(self):
        membership = WorkspaceMembership.objects.get(invite_token=self.invite_token)
        membership.invite_token = None
        membership.is_active = True
        membership.user = self.owner
        membership.save()

        user = User.objects.create_user(
            email="other@invite-test.com",
            password="secret123",
        )
        self.client.force_authenticate(user=user)
        response = self.client.post(
            "/api/v1/users/auth/invite/accept/",
            {"token": str(self.invite_token)},
            format="json",
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data["code"], InviteErrorCode.ALREADY_USED)
