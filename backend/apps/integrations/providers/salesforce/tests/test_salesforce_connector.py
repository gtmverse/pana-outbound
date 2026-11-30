"""Tests for Salesforce connector (Phase 4 migration)."""

from unittest.mock import patch

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.http import HttpResponse
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APIRequestFactory

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.salesforce.provider import SalesforceConnector
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SalesforceConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='sf@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='SF WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = SalesforceConnector()
        self.factory = APIRequestFactory()

    @patch('apps.integrations.providers.salesforce.provider.salesforce_service.resolve_oauth_app_credentials')
    @patch('apps.integrations.providers.salesforce.provider.salesforce_service.generate_auth_url')
    def test_start_connect(self, mock_auth_url, mock_resolve):
        mock_resolve.return_value = ('client-id', 'client-secret')
        mock_auth_url.return_value = 'https://login.salesforce.com/services/oauth2/authorize?state=x'
        result = self.connector.start_connect(
            self.workspace,
            self.user,
            redirect_uri='http://localhost/callback',
        )
        self.assertIn('auth_url', result)
        self.assertTrue(OAuthState.objects.filter(provider='salesforce').exists())

    @override_settings(API_BASE_URL='https://api.example.com')
    @patch('apps.integrations.services.salesforce_fields.provision')
    @patch('apps.integrations.providers.salesforce.provider.salesforce_service.auto_setup_outbound_messages')
    @patch('apps.integrations.providers.salesforce.provider.salesforce_service.exchange_code_for_tokens')
    def test_complete_connect_creates_connection(self, mock_exchange, mock_setup, mock_provision):
        mock_provision.return_value = {'created': [], 'reused': ['Lead Event Name'], 'errors': [], 'field_map': {}}
        mock_exchange.return_value = (
            {
                'access_token': 'access-abc',
                'refresh_token': 'refresh-xyz',
                'instance_url': 'https://example.my.salesforce.com',
                'id': 'https://login.salesforce.com/id/00Dorg/005user',
            },
            None,
        )
        mock_setup.return_value = (True, [])
        state = 'sf-state'
        OAuthState.create_state(
            state=state,
            user_id=str(self.user.id),
            redirect_uri='http://localhost/callback',
            provider='salesforce',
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
        self.assertEqual(conn.provider_key, 'salesforce')
        self.assertEqual(conn.config.get('salesforce_org_id'), '00Dorg')
        mock_setup.assert_called_once()
        expected_url = (
            f'https://api.example.com/api/v1/integrations/salesforce/webhook/{self.workspace.id}/'
        )
        self.assertEqual(mock_setup.call_args[0][1], expected_url)
        # Connect provisions the event fields with the new access token.
        self.assertEqual(mock_provision.call_args.args[1], 'access-abc')
        self.assertEqual(result['fields']['reused'], ['Lead Event Name'])

    @patch('apps.integrations.providers.salesforce.provider.salesforce_service.verify_salesforce_webhook_org')
    @patch('apps.integrations.providers.salesforce.provider.salesforce_service.handle_outbound_message')
    def test_handle_webhook_returns_soap(self, mock_handle, mock_verify):
        mock_verify.return_value = True
        mock_handle.return_value = ('<soap:ack/>', {'status': 'ok'})
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='salesforce',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
        )
        request = self.factory.post('/webhook/', '<xml/>', content_type='text/xml')
        result = self.connector.handle_webhook(conn, '<xml/>', request=request)
        self.assertIsInstance(result, HttpResponse)
        self.assertEqual(result.content.decode(), '<soap:ack/>')


class SalesforcePlatformTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='sf-plat@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='SF Platform')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.providers.salesforce.provider.salesforce_service.resolve_oauth_app_credentials')
    @patch('apps.integrations.providers.salesforce.provider.salesforce_service.generate_auth_url')
    def test_platform_connect(self, mock_auth_url, mock_resolve):
        mock_resolve.return_value = ('client-id', 'client-secret')
        mock_auth_url.return_value = 'https://login.salesforce.com/services/oauth2/authorize'
        url = f'/api/v1/{self.workspace.id}/integrations/salesforce/connect/'
        response = self.client.post(
            url,
            {'redirect_uri': 'http://localhost/callback'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn('auth_url', response.data)
