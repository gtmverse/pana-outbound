"""Tests for Google Calendar connector (Connection-only, Phase 12)."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.google_calendar.provider import GoogleCalendarConnector
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(
    GOOGLE_OAUTH_CLIENT_ID='test-client-id',
    GOOGLE_OAUTH_CLIENT_SECRET='test-secret',
)
class GoogleCalendarConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='gcal@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='GCal WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = GoogleCalendarConnector()
        self.client = __import__('rest_framework.test', fromlist=['APIClient']).APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.providers.google_calendar.provider.OAuthService.generate_google_auth_url')
    def test_start_connect_returns_auth_url(self, mock_auth_url):
        mock_auth_url.return_value = 'https://accounts.google.com/o/oauth2/v2/auth?state=abc'
        result = self.connector.start_connect(
            self.workspace,
            self.user,
            redirect_uri='http://localhost/callback',
        )
        self.assertIn('auth_url', result)
        self.assertTrue(OAuthState.objects.filter(provider='google').exists())

    @patch('apps.integrations.providers.google_calendar.provider.CalendarService.sync_event_to_google_calendar')
    @patch('apps.integrations.providers.google_calendar.provider.CalendarService.exchange_code_for_tokens')
    def test_complete_connect_writes_connection_only(self, mock_exchange, mock_sync):
        mock_exchange.return_value = {
            'access_token': 'access-123',
            'refresh_token': 'refresh-456',
            'expires_in': 3600,
            'scope': 'calendar email',
        }
        state = 'oauth-state-token'
        OAuthState.create_state(
            state=state,
            user_id=str(self.user.id),
            redirect_uri='http://localhost/callback',
            provider='google',
            workspace_id=str(self.workspace.id),
        )

        result = self.connector.complete_connect(
            self.workspace,
            self.user,
            code='auth-code',
            state=state,
            redirect_uri='http://localhost/callback',
        )

        self.assertTrue(result['is_connected'])
        self.assertIn('connection_id', result)
        conn = Connection.objects.get(id=result['connection_id'])
        self.assertEqual(conn.provider_key, 'google-calendar')
        self.assertEqual(conn.external_account_id, str(self.user.id))
        self.assertEqual(conn.credentials['access_token'], 'access-123')

    def test_disconnect_user_marks_connection_disconnected(self):
        conn = Connection.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            provider_key='google-calendar',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(self.user.id),
            credentials={'access_token': 'x', 'refresh_token': 'r'},
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now(),
        )
        self.assertTrue(self.connector.disconnect_user(self.workspace, self.user))
        conn.refresh_from_db()
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)

    @patch('apps.integrations.providers.google_calendar.provider.OAuthService.generate_google_auth_url')
    def test_platform_connect_endpoint(self, mock_auth_url):
        mock_auth_url.return_value = 'https://accounts.google.com/o/oauth2/v2/auth'
        url = f'/api/v1/{self.workspace.id}/integrations/google-calendar/connect/'
        response = self.client.post(
            url,
            {'redirect_uri': 'http://localhost/callback'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn('auth_url', response.data)
