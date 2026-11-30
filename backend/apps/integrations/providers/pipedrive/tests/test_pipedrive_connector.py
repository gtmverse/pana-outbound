"""Tests for Pipedrive connector (Phase 4 migration)."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient, APIRequestFactory

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.pipedrive.provider import PipedriveConnector
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class PipedriveConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='pd@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='PD WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = PipedriveConnector()
        self.factory = APIRequestFactory()

    @patch('apps.integrations.providers.pipedrive.provider.pipedrive_service.get_client_id')
    @patch('apps.integrations.providers.pipedrive.provider.pipedrive_service.generate_auth_url')
    def test_start_connect(self, mock_auth_url, mock_client_id):
        mock_client_id.return_value = 'client-id'
        mock_auth_url.return_value = 'https://oauth.pipedrive.com/oauth/authorize?state=x'
        result = self.connector.start_connect(
            self.workspace,
            self.user,
            redirect_uri='http://localhost/callback',
        )
        self.assertIn('auth_url', result)
        self.assertTrue(OAuthState.objects.filter(provider='pipedrive').exists())

    @patch('apps.integrations.services.pipedrive_fields.provision')
    @patch('apps.integrations.providers.pipedrive.provider.pipedrive_service.exchange_code_for_tokens')
    def test_complete_connect_creates_connection(self, mock_exchange, mock_provision):
        mock_provision.return_value = {'created': ['Event Name'], 'reused': [], 'errors': [], 'field_map': {}}
        mock_exchange.return_value = (
            {
                'access_token': 'access-abc',
                'refresh_token': 'refresh-xyz',
                'expires_in': 3600,
                'api_domain': 'company.pipedrive.com',
            },
            None,
        )
        state = 'pd-state'
        OAuthState.create_state(
            state=state,
            user_id=str(self.user.id),
            redirect_uri='http://localhost/callback',
            provider='pipedrive',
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
        self.assertEqual(conn.provider_key, 'pipedrive')
        self.assertEqual(conn.external_account_id, '')
        # Connect provisions the event fields with the new access token.
        self.assertEqual(mock_provision.call_args.args[1], 'access-abc')
        self.assertEqual(
            result['fields'], {'created': ['Event Name'], 'reused': [], 'errors': [], 'fields': {}}
        )

    @patch('apps.integrations.providers.pipedrive.provider.pipedrive_service.verify_pipedrive_webhook_request')
    def test_verify_webhook_delegates_to_service(self, mock_verify):
        mock_verify.return_value = True
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            credentials={'access_token': 'enc', 'webhook_secret': 'secret'},
            status=ConnectionStatus.CONNECTED,
        )
        request = self.factory.post('/webhook/', {}, format='json')
        self.assertTrue(self.connector.verify_webhook(request, conn))
        mock_verify.assert_called_once()
        self.assertEqual(mock_verify.call_args[0][1].connection.id, conn.id)

    @patch('apps.integrations.providers.pipedrive.provider.pipedrive_service.handle_person_webhook')
    def test_handle_webhook_person_events(self, mock_handle):
        mock_handle.return_value = {'status': 'ok'}
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            credentials={'access_token': 'x'},
            status=ConnectionStatus.CONNECTED,
        )
        payload = {'meta': {'object': 'person'}, 'current': {}}
        result = self.connector.handle_webhook(conn, payload)
        self.assertEqual(result['status'], 'ok')
        mock_handle.assert_called_once()

    def test_handle_webhook_ignores_non_person(self):
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            credentials={'access_token': 'x'},
            status=ConnectionStatus.CONNECTED,
        )
        result = self.connector.handle_webhook(conn, {'meta': {'object': 'deal'}})
        self.assertEqual(result['status'], 'ignored')


class PipedrivePlatformTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='pd-plat@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='PD Platform')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.providers.pipedrive.provider.pipedrive_service.get_client_id')
    @patch('apps.integrations.providers.pipedrive.provider.pipedrive_service.generate_auth_url')
    def test_platform_connect(self, mock_auth_url, mock_client_id):
        mock_client_id.return_value = 'client-id'
        mock_auth_url.return_value = 'https://oauth.pipedrive.com/oauth/authorize'
        url = f'/api/v1/{self.workspace.id}/integrations/pipedrive/connect/'
        response = self.client.post(
            url,
            {'redirect_uri': 'http://localhost/callback'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn('auth_url', response.data)
