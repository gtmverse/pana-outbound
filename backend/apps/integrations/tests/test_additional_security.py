"""Tests for additional security hardening (Track 1)."""

import secrets
import uuid
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient, APIRequestFactory

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.knowlarity.provider import KnowlarityConnector
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class KnowlarityWebhookSecretTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='knowlarity@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Knowlarity Security WS')
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='knowlarity',
            auth_type=AuthType.API_KEY,
            external_account_id='+15551234567',
            credentials={'webhook_secret': 'header-only-secret'},
            status=ConnectionStatus.CONNECTED,
        )
        self.connector = KnowlarityConnector()
        self.factory = APIRequestFactory()

    def test_accepts_valid_header_secret(self):
        request = self.factory.post(
            '/webhook/',
            {},
            HTTP_X_KNOWLARITY_WEBHOOK_SECRET='header-only-secret',
        )
        self.assertTrue(self.connector.verify_webhook(request, self.connection))

    def test_rejects_query_param_secret(self):
        request = self.factory.post(
            '/webhook/?webhook_secret=header-only-secret',
            {},
            HTTP_X_KNOWLARITY_WEBHOOK_SECRET='header-only-secret',
        )
        self.assertFalse(self.connector.verify_webhook(request, self.connection))


class CalendarOAuthStateTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='calendar-oauth@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Calendar OAuth WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.api.calendar.OAuthService.generate_google_auth_url')
    def test_connect_stores_oauth_state(self, mock_auth_url):
        mock_auth_url.return_value = 'https://accounts.google.com/o/oauth2/auth?state=test'
        response = self.client.post(
            '/api/v1/integrations/calendar/connect/',
            {
                'provider': 'google',
                'redirect_uri': 'http://localhost/auth/google-calendar/callback',
                'workspace_id': str(self.workspace.id),
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(OAuthState.objects.count(), 1)
        state_row = OAuthState.objects.first()
        self.assertEqual(str(state_row.user_id), str(self.user.id))
        self.assertEqual(str(state_row.workspace_id), str(self.workspace.id))
        mock_auth_url.assert_called_once()
        self.assertEqual(mock_auth_url.call_args.kwargs['state'], state_row.state)

    @patch('apps.integrations.services.calendar_service.CalendarService.exchange_code_for_tokens')
    def test_callback_consumes_oauth_state(self, mock_exchange):
        state = secrets.token_urlsafe(32)
        OAuthState.create_state(
            state=state,
            user_id=str(self.user.id),
            redirect_uri='http://localhost/auth/google-calendar/callback',
            provider='google',
            workspace_id=str(self.workspace.id),
        )
        mock_exchange.return_value = {
            'access_token': 'access',
            'refresh_token': 'refresh',
            'expires_in': 3600,
            'scope': 'calendar',
        }
        response = self.client.post(
            '/api/v1/integrations/calendar/callback/',
            {
                'provider': 'google',
                'code': 'auth-code',
                'state': state,
                'redirect_uri': 'http://localhost/auth/google-calendar/callback',
                'workspace_id': str(self.workspace.id),
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(OAuthState.objects.count(), 0)
        self.assertEqual(response.data['workspace_id'], str(self.workspace.id))

    def test_callback_rejects_invalid_state(self):
        response = self.client.post(
            '/api/v1/integrations/calendar/callback/',
            {
                'provider': 'google',
                'code': 'auth-code',
                'state': 'not-a-real-state',
                'redirect_uri': 'http://localhost/auth/google-calendar/callback',
                'workspace_id': str(self.workspace.id),
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class TokenRefreshSecurityTests(TestCase):
    def test_refresh_does_not_leak_exception_details(self):
        client = APIClient()
        response = client.post(
            '/api/v1/users/auth/token/refresh/',
            {'refresh': 'not-a-valid-token'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertNotIn('detail', response.data)
        self.assertEqual(response.data.get('code'), 'token_not_valid')


class IntegrationSyncGenericErrorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='sync-err@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Sync Error WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        from apps.events.models import Event
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Test Event',
            owner=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.api.pipedrive.pipedrive_service.sync_persons')
    def test_pipedrive_sync_does_not_leak_exception_message(self, mock_sync):
        mock_sync.side_effect = RuntimeError('super-secret-internal-db-hostname')
        response = self.client.post(
            '/api/v1/integrations/pipedrive/sync/',
            {
                'workspace_id': str(self.workspace.id),
                'event_id': str(self.event.id),
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_500_INTERNAL_SERVER_ERROR)
        self.assertEqual(response.data.get('error'), 'Sync failed')
        self.assertNotIn('super-secret', str(response.data))

    @patch('apps.integrations.api.salesforce.salesforce_service.sync_contacts')
    def test_salesforce_sync_does_not_leak_exception_message(self, mock_sync):
        mock_sync.side_effect = RuntimeError('internal-salesforce-token-xyz')
        response = self.client.post(
            '/api/v1/integrations/salesforce/sync/',
            {
                'workspace_id': str(self.workspace.id),
                'event_id': str(self.event.id),
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_500_INTERNAL_SERVER_ERROR)
        self.assertEqual(response.data.get('error'), 'Sync failed')
        self.assertNotIn('internal-salesforce', str(response.data))
