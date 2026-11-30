"""Tests for Microsoft Calendar connector — per-user Connection rows."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.Microsoft_Calendar.provider import (
    MicrosoftCalendarConnector,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(
    MICROSOFT_OAUTH_CLIENT_ID='test-client-id',
    MICROSOFT_OAUTH_CLIENT_SECRET='test-secret',
)
class MicrosoftCalendarConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='mscal@test.com', password='secret123')
        self.other = User.objects.create_user(email='mscal2@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='MSCal WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.other, is_active=True, role='member'
        )
        self.connector = MicrosoftCalendarConnector()

    def _oauth_state(self, user):
        state = f'oauth-state-{user.id}'
        OAuthState.create_state(
            state=state,
            user_id=str(user.id),
            redirect_uri='http://localhost/callback',
            provider='microsoft',
            workspace_id=str(self.workspace.id),
        )
        return state

    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.sync_event_to_microsoft_calendar'
    )
    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.get_user_profile'
    )
    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.exchange_code_for_tokens'
    )
    def test_complete_connect_keys_connection_by_pana_user_id(
        self, mock_exchange, mock_profile, mock_sync
    ):
        mock_exchange.return_value = {
            'access_token': 'access-123',
            'refresh_token': 'refresh-456',
            'expires_in': 3600,
            'scope': 'offline_access User.Read Calendars.ReadWrite',
        }
        mock_profile.return_value = {
            'id': 'ms-graph-user-aaa',
            'mail': 'mscal@contoso.com',
            'displayName': 'MS User',
        }
        state = self._oauth_state(self.user)

        result = self.connector.complete_connect(
            self.workspace,
            self.user,
            code='auth-code',
            state=state,
            redirect_uri='http://localhost/callback',
        )

        self.assertTrue(result['is_connected'])
        conn = Connection.objects.get(id=result['connection_id'])
        self.assertEqual(conn.provider_key, 'microsoft-calendar')
        self.assertEqual(conn.external_account_id, str(self.user.id))
        self.assertEqual(conn.created_by_id, self.user.id)
        self.assertEqual(conn.config.get('microsoft_user_id'), 'ms-graph-user-aaa')
        self.assertEqual(conn.credentials['access_token'], 'access-123')

    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.sync_event_to_microsoft_calendar'
    )
    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.get_user_profile'
    )
    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.exchange_code_for_tokens'
    )
    def test_two_users_can_each_connect(self, mock_exchange, mock_profile, mock_sync):
        mock_exchange.return_value = {
            'access_token': 'access-123',
            'refresh_token': 'refresh-456',
            'expires_in': 3600,
            'scope': 'Calendars.ReadWrite',
        }
        mock_profile.side_effect = [
            {'id': 'ms-aaa', 'mail': 'a@contoso.com'},
            {'id': 'ms-bbb', 'mail': 'b@contoso.com'},
        ]

        self.connector.complete_connect(
            self.workspace,
            self.user,
            code='code-a',
            state=self._oauth_state(self.user),
            redirect_uri='http://localhost/callback',
        )
        self.connector.complete_connect(
            self.workspace,
            self.other,
            code='code-b',
            state=self._oauth_state(self.other),
            redirect_uri='http://localhost/callback',
        )

        rows = Connection.objects.filter(
            workspace=self.workspace,
            provider_key='microsoft-calendar',
            status=ConnectionStatus.CONNECTED,
        )
        self.assertEqual(rows.count(), 2)
        self.assertEqual(
            set(rows.values_list('external_account_id', flat=True)),
            {str(self.user.id), str(self.other.id)},
        )

    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.sync_event_to_microsoft_calendar'
    )
    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.get_user_profile'
    )
    @patch(
        'apps.integrations.providers.Microsoft_Calendar.provider.'
        'MicrosoftCalendarService.exchange_code_for_tokens'
    )
    def test_reconnect_migrates_legacy_graph_account_id(
        self, mock_exchange, mock_profile, mock_sync
    ):
        legacy = Connection.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            provider_key='microsoft-calendar',
            auth_type=AuthType.OAUTH2,
            external_account_id='ms-graph-user-aaa',
            credentials={'access_token': 'old', 'refresh_token': 'old-r'},
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now(),
        )
        mock_exchange.return_value = {
            'access_token': 'new-access',
            'refresh_token': 'new-refresh',
            'expires_in': 3600,
            'scope': 'Calendars.ReadWrite',
        }
        mock_profile.return_value = {
            'id': 'ms-graph-user-aaa',
            'mail': 'mscal@contoso.com',
        }

        result = self.connector.complete_connect(
            self.workspace,
            self.user,
            code='auth-code',
            state=self._oauth_state(self.user),
            redirect_uri='http://localhost/callback',
        )

        self.assertEqual(result['connection_id'], str(legacy.id))
        legacy.refresh_from_db()
        self.assertEqual(legacy.external_account_id, str(self.user.id))
        self.assertEqual(
            Connection.objects.filter(
                workspace=self.workspace, provider_key='microsoft-calendar'
            ).count(),
            1,
        )

    def test_disconnect_user_only_disconnects_that_user(self):
        mine = Connection.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            provider_key='microsoft-calendar',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(self.user.id),
            credentials={'access_token': 'x', 'refresh_token': 'r'},
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now(),
        )
        theirs = Connection.objects.create(
            workspace=self.workspace,
            created_by=self.other,
            provider_key='microsoft-calendar',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(self.other.id),
            credentials={'access_token': 'y', 'refresh_token': 'r'},
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now(),
        )

        self.assertTrue(self.connector.disconnect_user(self.workspace, self.user))
        mine.refresh_from_db()
        theirs.refresh_from_db()
        self.assertEqual(mine.status, ConnectionStatus.DISCONNECTED)
        self.assertEqual(theirs.status, ConnectionStatus.CONNECTED)
