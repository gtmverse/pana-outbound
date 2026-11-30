"""Bearer pat_ tokens must reach the access-token authenticator."""

from django.contrib.auth import get_user_model
from django.test import RequestFactory, TestCase
from rest_framework import status
from rest_framework.request import Request
from rest_framework.test import APIClient
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.tokens import RefreshToken

from apps.developers.services.tokens import create_workspace_access_token
from apps.users.authentication import (
    MultiKeyJWTAuthentication,
    PatSkippingJWTAuthentication,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class PatBearerAuthenticationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="pat-auth@example.com",
            password="password123",
            name="Pat Auth",
        )
        self.workspace = Workspace.objects.create(name="Pat WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.url = "/api/v1/users/users/"

    def test_jwt_bearer_authenticates(self):
        access = str(RefreshToken.for_user(self.user).access_token)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_valid_pat_bearer_authenticates(self):
        _record, raw = create_workspace_access_token(
            workspace=self.workspace,
            created_by=self.user,
            name="CI",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {raw}")
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_invalid_pat_bearer_is_rejected(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer pat_not_a_real_token")
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_missing_token_is_rejected(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_jwt_authenticators_skip_pat_prefix(self):
        request = Request(
            RequestFactory().get("/", HTTP_AUTHORIZATION="Bearer pat_abc")
        )
        self.assertIsNone(PatSkippingJWTAuthentication().authenticate(request))
        self.assertIsNone(MultiKeyJWTAuthentication().authenticate(request))

    def test_non_pat_garbage_still_fails_jwt_auth(self):
        request = Request(
            RequestFactory().get("/", HTTP_AUTHORIZATION="Bearer not-a-jwt")
        )
        with self.assertRaises(InvalidToken):
            PatSkippingJWTAuthentication().authenticate(request)
