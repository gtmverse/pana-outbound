"""Tests for Knowlarity connector (Connection-only, Phase 12)."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient, APIRequestFactory

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.providers.knowlarity.provider import KnowlarityConnector
from apps.integrations.services.credential_resolver import KnowlarityConnectionAdapter
from apps.integrations.services.knowlarity_service import is_call_end_event
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class KnowlarityConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='kl@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='KL WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = KnowlarityConnector()
        self.factory = APIRequestFactory()

    @patch('apps.integrations.providers.knowlarity.provider.register_knowlarity_notifications')
    def test_connect_writes_connection_only(self, mock_register):
        mock_register.return_value = (True, 'ok')
        body = {
            'knowlarity_number': '+919876543210',
            'sr_api_key': 'sr-key',
            'x_api_key': 'x-key',
            'channel': 'Basic',
        }
        result = self.connector.connect(
            self.workspace,
            self.user,
            body,
            webhook_url='https://api.example.com/webhooks/knowlarity/ws/',
        )
        self.assertEqual(result['knowlarity_number'], '+919876543210')
        self.assertIn('connection_id', result)
        conn = Connection.objects.get(id=result['connection_id'])
        self.assertEqual(conn.provider_key, 'knowlarity')
        self.assertEqual(conn.external_account_id, '+919876543210')
        self.assertEqual(conn.credentials['sr_api_key'], 'sr-key')
        self.assertNotIn('sr-key', conn.credentials.get('_raw', ''))

    def test_verify_webhook_rejects_query_secret(self):
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='knowlarity',
            auth_type=AuthType.API_KEY,
            external_account_id='+919876543210',
            credentials={'webhook_secret': 'super-secret'},
            status=ConnectionStatus.CONNECTED,
        )
        request = self.factory.post(
            '/webhook/?secret=super-secret',
            {},
            format='json',
        )
        self.assertFalse(self.connector.verify_webhook(request, conn))

    def test_verify_webhook_accepts_header(self):
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='knowlarity',
            auth_type=AuthType.API_KEY,
            external_account_id='+919876543210',
            credentials={'webhook_secret': 'super-secret'},
            status=ConnectionStatus.CONNECTED,
        )
        request = self.factory.post(
            '/webhook/',
            {},
            format='json',
            HTTP_X_KNOWLARITY_WEBHOOK_SECRET='super-secret',
        )
        self.assertTrue(self.connector.verify_webhook(request, conn))

    @patch('apps.integrations.providers.knowlarity.provider.create_lead_from_call_end')
    def test_handle_webhook_call_end(self, mock_create_lead):
        mock_lead = type('Lead', (), {'id': 'lead-uuid'})()
        mock_create_lead.return_value = mock_lead

        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='knowlarity',
            auth_type=AuthType.API_KEY,
            external_account_id='+919876543210',
            credentials={'webhook_secret': 'x', 'sr_api_key': 'sr', 'x_api_key': 'x'},
            status=ConnectionStatus.CONNECTED,
        )
        payload = {'event': 'HANGUP', 'customer_number': '+919876543210'}
        self.assertTrue(is_call_end_event(payload))
        result = self.connector.handle_webhook(conn, payload)
        self.assertEqual(result['status'], 'ok')
        mock_create_lead.assert_called_once()
        adapter_arg = mock_create_lead.call_args[0][0]
        self.assertIsInstance(adapter_arg, KnowlarityConnectionAdapter)
        self.assertEqual(mock_create_lead.call_args[0][1], payload)


class KnowlarityPlatformConnectTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='kl-platform@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='KL Platform')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.providers.knowlarity.provider.register_knowlarity_notifications')
    def test_platform_connect_endpoint(self, mock_register):
        mock_register.return_value = (True, 'ok')
        url = f'/api/v1/{self.workspace.id}/integrations/knowlarity/connect/'
        response = self.client.post(
            url,
            {
                'knowlarity_number': '+911111111111',
                'sr_api_key': 'sr',
                'x_api_key': 'x',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['knowlarity_number'], '+911111111111')
        self.assertTrue(Connection.objects.filter(workspace=self.workspace).exists())
