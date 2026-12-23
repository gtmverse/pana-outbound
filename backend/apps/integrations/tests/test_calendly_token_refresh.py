"""Tests for Calendly OAuth token refresh during sync."""

from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.integrations.api.calendly import (
    _refresh_calendly_token_if_needed,
    sync_calendly_bookings,
)
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.credential_resolver import CalendlyOAuthAdapter
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(
    CALENDLY_CLIENT_ID='client-id',
    CALENDLY_CLIENT_SECRET='client-secret',
)
class CalendlyTokenRefreshTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='cal-refresh@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Calendly Refresh WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            provider_key='calendly',
            external_account_id=str(self.user.id),
            auth_type=AuthType.OAUTH2,
            credentials={'access_token': 'expired-token', 'refresh_token': 'refresh-abc'},
            config={
                'calendly_user_uri': 'https://api.calendly.com/users/user-a',
                'calendly_organization_uri': 'https://api.calendly.com/organizations/org-a',
            },
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now() - timedelta(hours=1),
        )
        self.integration = CalendlyOAuthAdapter(self.connection, self.user)

    @patch('apps.integrations.api.calendly.requests.post')
    def test_refresh_updates_expired_token(self, mock_post):
        mock_post.return_value = MagicMock(
            status_code=200,
            **{
                'json.return_value': {
                    'access_token': 'new-token',
                    'refresh_token': 'refresh-xyz',
                    'expires_in': 3600,
                }
            },
        )
        mock_post.return_value.raise_for_status = MagicMock()

        self.assertTrue(_refresh_calendly_token_if_needed(self.integration))

        self.connection.refresh_from_db()
        self.assertEqual(self.connection.credentials['access_token'], 'new-token')
        self.assertEqual(self.connection.credentials['refresh_token'], 'refresh-xyz')
        self.assertGreater(self.connection.expires_at, timezone.now())

    # The refresh happens inside _calendly_get (via the auth headers), so patch the
    # HTTP layer underneath it rather than _calendly_get itself.
    @patch('apps.integrations.api.calendly.requests.get')
    @patch('apps.integrations.api.calendly.requests.post')
    def test_sync_refreshes_before_api_call(self, mock_post, mock_get):
        mock_post.return_value = MagicMock(
            status_code=200,
            **{
                'json.return_value': {
                    'access_token': 'fresh-token',
                    'refresh_token': 'refresh-abc',
                    'expires_in': 3600,
                }
            },
        )
        mock_post.return_value.raise_for_status = MagicMock()

        list_response = MagicMock()
        list_response.status_code = 200
        list_response.json.return_value = {'collection': []}
        list_response.raise_for_status = MagicMock()
        mock_get.return_value = list_response

        count = sync_calendly_bookings(self.integration, self.workspace)

        self.assertEqual(count, 0)
        mock_post.assert_called_once()  # the token refresh
        mock_get.assert_called_once()
        self.assertEqual(mock_get.call_args.kwargs['headers']['Authorization'], 'Bearer fresh-token')

    @patch('apps.integrations.api.calendly.requests.post')
    def test_sync_raises_when_refresh_fails(self, mock_post):
        mock_post.side_effect = Exception('refresh failed')

        with self.assertRaises(ValueError) as ctx:
            sync_calendly_bookings(self.integration, self.workspace)

        self.assertIn('session expired', str(ctx.exception).lower())
