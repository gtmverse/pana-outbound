"""Tests for per-workspace Salesforce Connected App credentials."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.providers.salesforce.provider import SalesforceConnector
from apps.integrations.services import salesforce_service
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(SALESFORCE_CLIENT_ID="global-client", SALESFORCE_CLIENT_SECRET="global-secret")
class SalesforceWorkspaceCredentialsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="sf-ws@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Customer WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role="admin",
        )
        self.connector = SalesforceConnector()

    def test_persist_oauth_app_credentials_creates_disconnected_connection(self):
        salesforce_service.persist_oauth_app_credentials(
            self.workspace,
            self.user,
            "workspace-client-id",
            "workspace-client-secret",
        )
        conn = Connection.objects.get(workspace=self.workspace, provider_key="salesforce")
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)
        self.assertEqual(conn.credentials["oauth_client_id"], "workspace-client-id")
        self.assertEqual(conn.credentials["oauth_client_secret"], "workspace-client-secret")

    def test_resolve_prefers_workspace_credentials_over_global(self):
        salesforce_service.persist_oauth_app_credentials(
            self.workspace,
            self.user,
            "workspace-client-id",
            "workspace-client-secret",
        )
        client_id, client_secret = salesforce_service.resolve_oauth_app_credentials(
            workspace_id=self.workspace.id,
        )
        self.assertEqual(client_id, "workspace-client-id")
        self.assertEqual(client_secret, "workspace-client-secret")

    @patch("apps.integrations.providers.salesforce.provider.salesforce_service.generate_auth_url")
    def test_start_connect_stores_credentials_from_body(self, mock_auth_url):
        mock_auth_url.return_value = "https://login.salesforce.com/services/oauth2/authorize?state=x"
        result = self.connector.start_connect(
            self.workspace,
            self.user,
            redirect_uri="https://app.example/auth/oauth/callback?provider=salesforce",
            client_id="customer-key",
            client_secret="customer-secret",
        )
        self.assertIn("auth_url", result)
        conn = Connection.objects.get(workspace=self.workspace, provider_key="salesforce")
        self.assertEqual(conn.credentials["oauth_client_id"], "customer-key")
        mock_auth_url.assert_called_once()
        self.assertEqual(mock_auth_url.call_args.kwargs["client_id"], "customer-key")

    @patch("apps.integrations.providers.salesforce.provider.salesforce_service.generate_auth_url")
    def test_start_connect_uses_existing_workspace_credentials(self, mock_auth_url):
        salesforce_service.persist_oauth_app_credentials(
            self.workspace,
            self.user,
            "stored-key",
            "stored-secret",
        )
        mock_auth_url.return_value = "https://login.salesforce.com/services/oauth2/authorize"
        self.connector.start_connect(
            self.workspace,
            self.user,
            redirect_uri="https://app.example/auth/oauth/callback?provider=salesforce",
        )
        self.assertEqual(mock_auth_url.call_args.kwargs["client_id"], "stored-key")

    def test_start_connect_requires_credentials_when_no_global_or_workspace(self):
        with self.settings(SALESFORCE_CLIENT_ID="", SALESFORCE_CLIENT_SECRET=""):
            with self.assertRaisesMessage(
                ValueError,
                "Salesforce Consumer Key is required. Enter your Connected App credentials first.",
            ):
                self.connector.start_connect(
                    self.workspace,
                    self.user,
                    redirect_uri="https://app.example/auth/oauth/callback?provider=salesforce",
                )

    @patch("apps.integrations.services.salesforce_service.requests.post")
    def test_exchange_code_uses_workspace_credentials(self, mock_post):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key="salesforce",
            auth_type=AuthType.OAUTH2,
            external_account_id="",
            status=ConnectionStatus.DISCONNECTED,
            credentials={
                "oauth_client_id": "workspace-client-id",
                "oauth_client_secret": "workspace-client-secret",
            },
        )
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {"access_token": "tok"}

        tokens, error = salesforce_service.exchange_code_for_tokens(
            "auth-code",
            "https://app.example/callback",
            client_id="workspace-client-id",
            client_secret="workspace-client-secret",
        )
        self.assertIsNone(error)
        self.assertEqual(tokens["access_token"], "tok")
        posted = mock_post.call_args.kwargs["data"]
        self.assertEqual(posted["client_id"], "workspace-client-id")
        self.assertEqual(posted["client_secret"], "workspace-client-secret")
