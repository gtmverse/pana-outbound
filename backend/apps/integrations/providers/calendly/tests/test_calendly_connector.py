"""Tests for Calendly connector (Phase 4 migration)."""

from unittest.mock import MagicMock, patch

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APIRequestFactory

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.calendly.provider import CalendlyConnector
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


# The token exchange needs app credentials; CI has none configured.
@override_settings(CALENDLY_CLIENT_ID='client-id', CALENDLY_CLIENT_SECRET='client-secret')
class CalendlyConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='cal@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Cal WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = CalendlyConnector()
        self.factory = APIRequestFactory()

    @patch.object(CalendlyConnector, 'build_authorize_url')
    def test_start_connect(self, mock_auth_url):
        mock_auth_url.return_value = 'https://auth.calendly.com/oauth/authorize?state=x'
        request = self.factory.get(
            '/connect/',
            {'redirect_uri': 'http://localhost/callback', 'workspace_id': str(self.workspace.id)},
        )
        request.user = self.user
        result = self.connector.start_connect(
            self.workspace,
            self.user,
            request=request,
        )
        self.assertIn('auth_url', result)
        self.assertTrue(OAuthState.objects.filter(provider='calendly').exists())

    @patch.object(CalendlyConnector, 'build_authorize_url')
    def test_connect_oauth_start_ignores_salesforce_client_kwargs(self, mock_auth_url):
        from apps.integrations.services.connector_runtime import connect_oauth_start

        mock_auth_url.return_value = 'https://auth.calendly.com/oauth/authorize?state=x'
        result = connect_oauth_start(
            'calendly',
            self.workspace,
            self.user,
            {
                'redirect_uri': 'https://api.example.com/api/v1/integrations/calendly/callback/',
                'app_domain': 'https://app.example.com/settings/integrations',
                'client_id': 'salesforce-only',
                'client_secret': 'salesforce-only',
            },
            request=None,
        )
        self.assertIn('auth_url', result)

    @patch('apps.integrations.providers.calendly.provider.requests.post')
    @patch('apps.integrations.providers.calendly.provider.requests.get')
    def test_complete_oauth_redirect_creates_connection(self, mock_get, mock_post):
        OAuthState.create_state(
            state='cal-state',
            user_id=str(self.user.id),
            redirect_uri='http://localhost/callback',
            provider='calendly',
            workspace_id=str(self.workspace.id),
        )
        token_response = MagicMock()
        token_response.raise_for_status = MagicMock()
        token_response.json.return_value = {
            'access_token': 'access-abc',
            'refresh_token': 'refresh-xyz',
            'expires_in': 3600,
        }
        mock_post.return_value = token_response

        user_response = MagicMock()
        user_response.raise_for_status = MagicMock()
        user_response.json.return_value = {
            'resource': {
                'uri': 'https://api.calendly.com/users/abc',
                'email': 'user@calendly.com',
                'name': 'Cal User',
                'current_organization': 'https://api.calendly.com/organizations/org1',
            }
        }
        mock_get.return_value = user_response

        request = self.factory.get('/callback/', {'code': 'auth-code', 'state': 'cal-state'})

        with patch('apps.integrations.api.calendly.register_webhook'):
            response = self.connector.complete_oauth_redirect(request)

        self.assertEqual(response.status_code, 302)
        conn = Connection.objects.get(workspace=self.workspace, provider_key='calendly')
        self.assertEqual(conn.config.get('calendly_email'), 'user@calendly.com')
        self.assertEqual(conn.external_account_id, str(self.user.id))
        self.assertEqual(conn.status, ConnectionStatus.CONNECTED)

    def _connect_other_member(self):
        other = User.objects.create_user(email='owner@test.com', password='secret123')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=other, is_active=True, role='admin'
        )
        return Connection.objects.create(
            workspace=self.workspace,
            provider_key='calendly',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(other.id),
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'a', 'refresh_token': 'r'},
            config={'calendly_email': 'paid@calendly.com'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=other,
        )

    @patch.object(CalendlyConnector, 'build_authorize_url')
    def test_start_connect_blocked_when_another_member_connected(self, mock_auth_url):
        self._connect_other_member()
        with self.assertRaisesMessage(ValueError, 'paid@calendly.com'):
            self.connector.start_connect(
                self.workspace, self.user, redirect_uri='http://localhost/callback'
            )
        mock_auth_url.assert_not_called()

    @patch('apps.integrations.providers.calendly.provider.requests.post')
    @patch('apps.integrations.providers.calendly.provider.requests.get')
    def test_complete_oauth_redirect_blocked_when_another_member_connected(
        self, mock_get, mock_post
    ):
        self._connect_other_member()
        OAuthState.create_state(
            state='cal-state-2',
            user_id=str(self.user.id),
            redirect_uri='http://localhost/callback',
            provider='calendly',
            workspace_id=str(self.workspace.id),
            app_domain='https://app.example.com/settings/integrations',
        )
        token_response = MagicMock()
        token_response.json.return_value = {'access_token': 'x', 'expires_in': 3600}
        mock_post.return_value = token_response
        user_response = MagicMock()
        user_response.json.return_value = {'resource': {'uri': 'u', 'email': 'me@calendly.com'}}
        mock_get.return_value = user_response

        request = self.factory.get('/callback/', {'code': 'c', 'state': 'cal-state-2'})
        response = self.connector.complete_oauth_redirect(request)

        self.assertEqual(response.status_code, 302)
        self.assertIn('calendly=already_connected', response['Location'])
        self.assertFalse(
            Connection.objects.filter(
                workspace=self.workspace, provider_key='calendly', created_by=self.user
            ).exists()
        )

    @patch('apps.integrations.api.calendly.delete_webhook')
    def test_disconnect_user(self, mock_delete):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='calendly',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(self.user.id),
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'enc', 'refresh_token': 'ref'},
            config={'webhook_id': 'https://api.calendly.com/webhook_subscriptions/1'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        self.assertTrue(self.connector.disconnect_user(self.workspace, self.user))
        conn = Connection.objects.get(workspace=self.workspace, provider_key='calendly')
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)

    @patch('apps.integrations.api.calendly.handle_invitee_created')
    def test_handle_global_webhook(self, mock_created):
        import hashlib
        import hmac
        import json

        from django.test import override_settings

        body = json.dumps({'event': 'invitee.created', 'payload': {'uri': 'x'}}).encode()
        signature = hmac.new(b'test-signing-key', body, hashlib.sha256).hexdigest()
        request = self.factory.post(
            '/webhook/',
            body,
            content_type='application/json',
            HTTP_CALENDLY_WEBHOOK_SIGNATURE=signature,
        )
        with override_settings(CALENDLY_WEBHOOK_SIGNING_KEY='test-signing-key'):
            response = self.connector.handle_global_webhook(request)
        self.assertEqual(response.status_code, 200)
        mock_created.assert_called_once()


class CalendlyPlatformTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='cal-plat@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Cal Platform')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch.object(CalendlyConnector, 'build_authorize_url')
    def test_platform_connect(self, mock_auth_url):
        mock_auth_url.return_value = 'https://auth.calendly.com/oauth/authorize'
        url = f'/api/v1/{self.workspace.id}/integrations/calendly/connect/'
        response = self.client.post(
            url,
            {'redirect_uri': 'http://localhost/callback'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn('auth_url', response.data)
