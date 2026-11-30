"""Knowlarity metadata and actions — Connection-only (Phase 12)."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.connection_metadata import build_connection_metadata

User = get_user_model()


class KnowlarityMetadataTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='kl-meta@test.com', password='secret123')
        from apps.workspaces.models import Workspace, WorkspaceMembership

        self.workspace = Workspace.objects.create(name='KL Meta')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='knowlarity',
            auth_type=AuthType.API_KEY,
            external_account_id='+919999999999',
            credentials={
                'sr_api_key': 'sr',
                'x_api_key': 'x',
                'webhook_secret': 'whsec',
            },
            config={
                'knowlarity_channel': 'Basic',
                'notifications_registered': True,
                'call_status_custom_field': 'call_status',
            },
            status=ConnectionStatus.CONNECTED,
            created_by=self.user,
        )

    def test_metadata_from_connection_without_legacy_table(self):
        meta = build_connection_metadata(self.connection, request=None)
        self.assertEqual(meta['knowlarity_number'], '+919999999999')
        self.assertTrue(meta['notifications_registered'])
        self.assertTrue(meta['webhook_secret_configured'])
        self.assertIn('/webhooks/knowlarity/', meta['webhook_url'])


class KnowlarityRegisterNotificationsActionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='kl-action@test.com', password='secret123')
        from apps.workspaces.models import Workspace, WorkspaceMembership

        self.workspace = Workspace.objects.create(name='KL Action')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='knowlarity',
            auth_type=AuthType.API_KEY,
            external_account_id='+918888888888',
            credentials={'sr_api_key': 'sr', 'x_api_key': 'x', 'webhook_secret': 's'},
            config={'knowlarity_channel': 'Basic'},
            status=ConnectionStatus.CONNECTED,
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.services.knowlarity_service.register_knowlarity_notifications')
    def test_register_notifications_action_uses_connection(self, mock_register):
        mock_register.return_value = (True, 'registered')
        url = f'/api/v1/integrations/connections/{self.connection.id}/actions/register-notifications/'
        response = self.client.post(url, {}, format='json')
        self.assertEqual(response.status_code, 200)
        mock_register.assert_called_once()
        adapter = mock_register.call_args[0][0]
        self.assertEqual(adapter.knowlarity_number, '+918888888888')
