"""Tests for HubSpot connector (Phase 4 migration)."""

from unittest.mock import patch

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient, APIRequestFactory

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.hubspot.provider import HubSpotConnector
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class HubSpotConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='hs@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='HS WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = HubSpotConnector()
        self.factory = APIRequestFactory()

    @patch('apps.integrations.providers.hubspot.provider.hubspot_service.get_client_id')
    @patch('apps.integrations.providers.hubspot.provider.hubspot_service.generate_auth_url')
    def test_start_connect(self, mock_auth_url, mock_client_id):
        mock_client_id.return_value = 'client-id'
        mock_auth_url.return_value = 'https://app.hubspot.com/oauth/authorize?state=x'
        result = self.connector.start_connect(
            self.workspace,
            self.user,
            redirect_uri='http://localhost/callback',
        )
        self.assertIn('auth_url', result)
        self.assertTrue(OAuthState.objects.filter(provider='hubspot').exists())

    @patch('apps.integrations.providers.hubspot.provider.hubspot_service.exchange_code_for_tokens')
    def test_complete_connect_creates_connection(self, mock_exchange):
        mock_exchange.return_value = (
            {
                'access_token': 'access-abc',
                'refresh_token': 'refresh-xyz',
                'expires_in': 21600,
                'hub_id': '12345',
                'scope': 'oauth crm.objects.contacts.read scheduler.meetings.meeting-link.read',
            },
            None,
        )
        state = 'hs-state'
        OAuthState.create_state(
            state=state,
            user_id=str(self.user.id),
            redirect_uri='http://localhost/callback',
            provider='hubspot',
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
        self.assertEqual(conn.provider_key, 'hubspot')
        self.assertEqual(conn.config.get('hubspot_portal_id'), '12345')
        self.assertIn('scheduler.meetings.meeting-link.read', conn.scopes)

    @patch('apps.integrations.providers.hubspot.provider.hubspot_service.verify_hubspot_webhook_request')
    def test_verify_webhook(self, mock_verify):
        mock_verify.return_value = True
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )
        request = self.factory.post('/webhook/', [], format='json')
        self.assertTrue(self.connector.verify_webhook(request, conn))

    @patch('apps.integrations.providers.hubspot.provider.hubspot_service.handle_contact_webhook')
    def test_handle_webhook_accepts_event_list(self, mock_handle):
        mock_handle.return_value = {'processed': 1}
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )
        events = [{'eventId': 1, 'subscriptionType': 'contact.propertyChange'}]
        result = self.connector.handle_webhook(conn, events)
        self.assertEqual(result['processed'], 1)
        mock_handle.assert_called_once_with(self.workspace, events, connection=conn)


class HubSpotPlatformTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='hs-plat@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='HS Platform')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.providers.hubspot.provider.hubspot_service.get_client_id')
    @patch('apps.integrations.providers.hubspot.provider.hubspot_service.generate_auth_url')
    def test_platform_connect(self, mock_auth_url, mock_client_id):
        mock_client_id.return_value = 'client-id'
        mock_auth_url.return_value = 'https://app.hubspot.com/oauth/authorize'
        url = f'/api/v1/{self.workspace.id}/integrations/hubspot/connect/'
        response = self.client.post(
            url,
            {'redirect_uri': 'http://localhost/callback'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn('auth_url', response.data)
