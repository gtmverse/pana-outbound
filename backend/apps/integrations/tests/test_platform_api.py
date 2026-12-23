"""Tests for generic integrations platform API (Phase 3)."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.providers.registry import get_registry
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class PlatformAPITests(TestCase):
    def setUp(self):
        get_registry.cache_clear()
        self.user = User.objects.create_user(email='platform@test.com', password='secret123')
        self.other = User.objects.create_user(email='other@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Platform WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.base = f'/api/v1/{self.workspace.id}/integrations'

    def test_catalog_returns_every_provider(self):
        response = self.client.get(f'{self.base}/catalog/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data['providers']), 16)
        self.assertIn('version', response.data)
        self.assertEqual(response['Cache-Control'], 'private, max-age=300')
        hubspot = next(p for p in response.data['providers'] if p['key'] == 'hubspot')
        self.assertFalse(hubspot['connected'])

    def test_catalog_marks_connected_providers(self):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'x'},
        )
        response = self.client.get(f'{self.base}/catalog/')
        hubspot = next(p for p in response.data['providers'] if p['key'] == 'hubspot')
        self.assertTrue(hubspot['connected'])

    def test_connections_never_returns_credentials(self):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='knowlarity',
            auth_type=AuthType.API_KEY,
            external_account_id='+15550001111',
            status=ConnectionStatus.CONNECTED,
            credentials={'sr_api_key': 'secret', 'x_api_key': 'secret2'},
        )
        response = self.client.get(f'{self.base}/connections/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 1)
        row = response.data['results'][0]
        self.assertNotIn('credentials', row)
        self.assertNotIn('secret', str(row))

    def test_connections_pagination(self):
        for i in range(3):
            Connection.objects.create(
                workspace=self.workspace,
                provider_key='knowlarity',
                auth_type=AuthType.API_KEY,
                external_account_id=f'+1555000{i:04d}',
                credentials={'sr_api_key': 'a', 'x_api_key': 'b'},
            )
        response = self.client.get(f'{self.base}/connections/?page=1&page_size=2')
        self.assertEqual(response.data['count'], 3)
        self.assertEqual(len(response.data['results']), 2)

    def test_non_member_denied(self):
        client = APIClient()
        client.force_authenticate(user=self.other)
        response = client.get(f'{self.base}/catalog/')
        self.assertEqual(response.status_code, 403)

    def test_connect_unknown_provider(self):
        response = self.client.post(
            f'{self.base}/unknown-provider/connect/',
            {'redirect_uri': 'http://localhost/callback'},
        )
        self.assertEqual(response.status_code, 404)

    def test_connect_requires_admin(self):
        WorkspaceMembership.objects.filter(workspace=self.workspace, user=self.user).update(
            role='viewer'
        )
        response = self.client.post(
            f'{self.base}/hubspot/connect/',
            {'redirect_uri': 'http://localhost/callback'},
        )
        self.assertEqual(response.status_code, 403)

    def test_disconnect_marks_connection_disconnected(self):
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'x'},
        )
        WorkspaceMembership.objects.filter(workspace=self.workspace, user=self.user).update(
            role='admin'
        )
        response = self.client.delete(f'/api/v1/integrations/connections/{conn.id}/')
        self.assertEqual(response.status_code, 200)
        conn.refresh_from_db()
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)

    def test_connection_sync_queues_background(self):
        conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'x'},
        )
        from unittest.mock import patch

        # HubSpot syncs go through the CRM contact sync engine, queued as a sync run.
        with patch(
            'apps.integrations.services.crm_sync.engine.start_crm_contact_sync',
            return_value={'status': 'queued', 'id': 'run-1'},
        ) as mock_start:
            response = self.client.post(
                f'/api/v1/integrations/connections/{conn.id}/sync/',
                {'background': True},
                format='json',
            )
        self.assertEqual(response.status_code, 202)
        mock_start.assert_called_once()
        self.assertTrue(mock_start.call_args.kwargs['queue'])
        self.assertEqual(response.data['sync_run_id'], 'run-1')
