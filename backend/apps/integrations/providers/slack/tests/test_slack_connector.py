"""Tests for slack connector scaffold."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIRequestFactory

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.slack.provider import SlackConnector
from apps.integrations.providers.registry import get_registry
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SlackConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='slack@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='SlackConnector WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = SlackConnector()
        self.factory = APIRequestFactory()

    def test_manifest_registered(self):
        definition = get_registry().require('slack')
        self.assertEqual(definition.key, 'slack')
        self.assertEqual(definition.auth_type, 'oauth2')

    @patch('apps.integrations.providers.slack.provider.slack_service.generate_auth_url')
    def test_start_connect(self, mock_auth_url):
        mock_auth_url.return_value = 'https://slack.com/oauth/v2/authorize?state=x'
        result = self.connector.start_connect(
            self.workspace,
            self.user,
            redirect_uri='http://localhost/callback',
        )
        self.assertIn('auth_url', result)
        self.assertTrue(OAuthState.objects.filter(provider='slack').exists())

    @patch('apps.integrations.providers.slack.provider.slack_service.exchange_code_for_tokens')
    def test_complete_connect_creates_connection(self, mock_exchange):
        mock_exchange.return_value = (
            {
                'access_token': 'xoxb-access-abc',
                'refresh_token': '',
                'expires_in': 3600,
                'bot_user_id': 'U12345',
            },
            None,
        )
        state = 'slack-state'
        OAuthState.create_state(
            state=state,
            user_id=str(self.user.id),
            redirect_uri='http://localhost/callback',
            provider='slack',
            workspace_id=str(self.workspace.id),
        )
        result = self.connector.complete_connect(
            self.workspace,
            self.user,
            code='auth-code',
            state=state,
            redirect_uri='http://localhost/callback',
        )
        self.assertTrue(result['connected'])
        self.assertIn('connection_id', result)
        conn = Connection.objects.get(id=result['connection_id'])
        self.assertEqual(conn.provider_key, 'slack')
        self.assertEqual(conn.credentials.get('access_token'), 'xoxb-access-abc')

    def test_disconnect(self):
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='slack',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )
        self.connector.disconnect(conn)
        conn.refresh_from_db()
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)

    @patch('apps.integrations.providers.slack.provider.slack_service.verify_slack_signature')
    def test_verify_webhook(self, mock_verify):
        mock_verify.return_value = True
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='slack',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )
        request = self.factory.post('/webhook/', {}, format='json')
        self.assertTrue(self.connector.verify_webhook(request, conn))

    @patch('apps.integrations.providers.slack.provider.slack_service.handle_event')
    def test_handle_webhook(self, mock_handle):
        mock_handle.return_value = {'status': 'ok', 'handled': True, 'event_type': 'message'}
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='slack',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )
        payload = {'type': 'event_callback', 'event': {'type': 'message'}}
        result = self.connector.handle_webhook(conn, payload)
        self.assertEqual(result['status'], 'ok')
        mock_handle.assert_called_once_with(conn, payload)

    # ------------------------------------------------------------------
    # Webhook-specific tests (url_verification, signature, malformed)
    # ------------------------------------------------------------------

    def test_url_verification_challenge(self):
        """url_verification handshake returns the challenge value."""
        from apps.integrations.services.slack_service import handle_event_payload

        payload = {'type': 'url_verification', 'challenge': 'test-challenge-abc'}
        result = handle_event_payload(self.workspace, payload)
        self.assertEqual(result, {'challenge': 'test-challenge-abc'})

    def test_url_verification_missing_challenge(self):
        """url_verification with no challenge key returns empty string."""
        from apps.integrations.services.slack_service import handle_event_payload

        payload = {'type': 'url_verification'}
        result = handle_event_payload(self.workspace, payload)
        self.assertEqual(result, {'challenge': ''})

    @patch('apps.integrations.services.slack_service.verify_slack_signature')
    def test_valid_signed_event_callback_processed(self, mock_verify):
        """A valid signed event_callback is processed and returns handled=true."""
        mock_verify.return_value = True
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='slack',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )
        request = self.factory.post('/webhook/', {}, format='json')
        self.assertTrue(self.connector.verify_webhook(request, conn))

        payload = {
            'type': 'event_callback',
            'event': {'type': 'message', 'text': 'hello'},
        }
        result = self.connector.handle_webhook(conn, payload)
        self.assertEqual(result['status'], 'ok')
        self.assertTrue(result['handled'])
        self.assertEqual(result['event_type'], 'message')

    @patch('apps.integrations.services.slack_service.get_signing_secret')
    def test_invalid_unsigned_request_rejected(self, mock_secret):
        """A request without valid signature headers is rejected."""
        mock_secret.return_value = 'real-secret-value'
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='slack',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )
        request = self.factory.post(
            '/webhook/',
            '{"type":"event_callback"}',
            content_type='application/json',
        )
        # No X-Slack-Signature / X-Slack-Request-Timestamp headers
        self.assertFalse(self.connector.verify_webhook(request, conn))

    # ------------------------------------------------------------------
    # Uninstall / token revocation
    # ------------------------------------------------------------------

    def _connected_connection(self):
        return Connection.objects.create(
            workspace=self.workspace,
            provider_key='slack',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )

    def test_app_uninstalled_disconnects_connection(self):
        conn = self._connected_connection()
        payload = {'type': 'event_callback', 'event': {'type': 'app_uninstalled'}}

        result = self.connector.handle_webhook(conn, payload)

        self.assertTrue(result['handled'])
        conn.refresh_from_db()
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)

    def test_tokens_revoked_for_bot_disconnects_connection(self):
        conn = self._connected_connection()
        payload = {
            'type': 'event_callback',
            'event': {'type': 'tokens_revoked', 'tokens': {'bot': ['U12345']}},
        }

        result = self.connector.handle_webhook(conn, payload)

        self.assertTrue(result['handled'])
        conn.refresh_from_db()
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)

    def test_tokens_revoked_without_bot_token_keeps_connection(self):
        """Only user tokens revoked — we store no user token, so stay connected."""
        conn = self._connected_connection()
        payload = {
            'type': 'event_callback',
            'event': {'type': 'tokens_revoked', 'tokens': {'oauth': ['U999']}},
        }

        result = self.connector.handle_webhook(conn, payload)

        self.assertFalse(result['handled'])
        conn.refresh_from_db()
        self.assertEqual(conn.status, ConnectionStatus.CONNECTED)

    def test_malformed_payload_safe_response(self):
        """Malformed payloads (non-dict, missing type) don't crash."""
        from apps.integrations.services.slack_service import handle_event_payload

        # Non-dict payload
        result = handle_event_payload(self.workspace, 'not-a-dict')
        self.assertEqual(result['status'], 'ignored')
        self.assertIn('invalid payload', result['reason'])

        # Missing 'type' key
        result = handle_event_payload(self.workspace, {'event': {}})
        self.assertEqual(result['status'], 'ignored')
        self.assertIn('unsupported type', result['reason'])

        # None payload
        result = handle_event_payload(self.workspace, None)
        self.assertEqual(result['status'], 'ignored')