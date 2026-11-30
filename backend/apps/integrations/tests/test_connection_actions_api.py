"""Tests for connection detail and actions API (Phase 11)."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ConnectionDetailAndActionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='actions@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Actions WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'tok', 'refresh_token': 'ref', 'webhook_secret': 'sec'},
            config={'pipedrive_company_domain': 'acme'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )

    def test_connection_detail_includes_metadata(self):
        response = self.client.get(f'/api/v1/integrations/connections/{self.connection.id}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['provider_key'], 'pipedrive')
        self.assertEqual(response.data['metadata']['pipedrive_company_domain'], 'acme')
        self.assertIn('webhook_url', response.data['metadata'])
        self.assertIn('/webhooks/pipedrive/', response.data['metadata']['webhook_url'])
        self.assertNotIn('credentials', response.data)

    def test_connection_detail_denied_for_non_member(self):
        other = User.objects.create_user(email='other@test.com', password='secret123')
        client = APIClient()
        client.force_authenticate(user=other)
        response = client.get(f'/api/v1/integrations/connections/{self.connection.id}/')
        self.assertEqual(response.status_code, 403)

    def test_unsupported_action_returns_404(self):
        response = self.client.post(
            f'/api/v1/integrations/connections/{self.connection.id}/actions/unknown/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, 404)

    @override_settings(API_BASE_URL='https://eventsapi.pana.space')
    @patch('apps.integrations.services.pipedrive_service.register_webhook')
    def test_pipedrive_register_webhook_action(self, mock_register):
        mock_register.return_value = (True, None)
        response = self.client.post(
            f'/api/v1/integrations/connections/{self.connection.id}/actions/register-webhook/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['registered'])
        mock_register.assert_called_once()
        expected_url = (
            'https://eventsapi.pana.space/api/v1/integrations/webhooks/pipedrive/'
            f'{self.workspace.id}/'
        )
        self.assertEqual(mock_register.call_args[0][1], expected_url)

    def test_disconnect_still_works_via_delete(self):
        response = self.client.delete(f'/api/v1/integrations/connections/{self.connection.id}/')
        self.assertEqual(response.status_code, 200)
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.status, ConnectionStatus.DISCONNECTED)
