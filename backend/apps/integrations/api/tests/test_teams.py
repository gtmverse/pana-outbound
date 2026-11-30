from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class TeamsApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='test@example.com', password='password123')
        self.workspace = Workspace.objects.create(name='Test Workspace')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role='admin'
        )
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.api.teams.connector_runtime.connect_oauth_start')
    def test_teams_connect(self, mock_start):
        mock_start.return_value = {'auth_url': 'https://auth.example.com'}
        
        # Success
        response = self.client.post(reverse('teams_connect'), {'workspace_id': str(self.workspace.id)}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['auth_url'], 'https://auth.example.com')
        
        # 400 without workspace_id
        response = self.client.post(reverse('teams_connect'), {}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        
        # 403 if user isn't a workspace member
        other_user = User.objects.create_user(email='other@example.com', password='password123')
        self.client.force_authenticate(user=other_user)
        response = self.client.post(reverse('teams_connect'), {'workspace_id': str(self.workspace.id)}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    @patch('apps.integrations.api.teams.connector_runtime.connect_oauth_complete')
    def test_teams_callback(self, mock_complete):
        mock_complete.return_value = {'connected': True}
        
        # Success
        response = self.client.post(reverse('teams_callback'), {
            'workspace_id': str(self.workspace.id),
            'code': 'abc',
            'state': 'xyz'
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        
        # 400 if code/state missing
        response = self.client.post(reverse('teams_callback'), {
            'workspace_id': str(self.workspace.id),
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        
        # 400 on ValueError from token exchange
        mock_complete.side_effect = ValueError("Invalid token")
        response = self.client.post(reverse('teams_callback'), {
            'workspace_id': str(self.workspace.id),
            'code': 'abc',
            'state': 'xyz'
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    @patch('apps.integrations.api.teams.resolve_teams_auth')
    def test_teams_status(self, mock_resolve):
        # Assert connected: false when no connection exists
        mock_resolve.return_value = None
        response = self.client.get(reverse('teams_status'), {'workspace_id': str(self.workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(response.data['connected'])
        
        # Assert connected: true with connected_at/expires_at when resolve_teams_auth returns connection
        class MockConnection:
            created_at = '2025-01-01T00:00:00Z'
            expires_at = '2025-01-01T01:00:00Z'
            
        class MockAuth:
            connection = MockConnection()
            
        mock_resolve.return_value = MockAuth()
        response = self.client.get(reverse('teams_status'), {'workspace_id': str(self.workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['connected'])
        self.assertEqual(response.data['connected_at'], '2025-01-01T00:00:00Z')
        self.assertEqual(response.data['expires_at'], '2025-01-01T01:00:00Z')

    @patch('apps.integrations.api.teams.connector_runtime.disconnect_workspace_legacy')
    def test_teams_disconnect(self, mock_disconnect):
        response = self.client.post(reverse('teams_disconnect'), {'workspace_id': str(self.workspace.id)}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_disconnect.assert_called_once()
        self.assertFalse(response.data['connected'])

    @patch('apps.integrations.services.teams_service.list_joined_teams')
    @patch('apps.integrations.api.teams.resolve_teams_auth')
    def test_teams_teams(self, mock_resolve, mock_joined_teams):
        # 400 if Teams not connected
        mock_resolve.return_value = None
        response = self.client.get(reverse('teams_teams'), {'workspace_id': str(self.workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        
        # Success
        mock_resolve.return_value = object()  # dummy auth
        mock_joined_teams.return_value = (
            [{'id': 't1', 'displayName': 'Team 1'}],
            None
        )
        
        response = self.client.get(reverse('teams_teams'), {'workspace_id': str(self.workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['teams']), 1)
        self.assertEqual(response.data['teams'][0]['name'], 'Team 1')
        self.assertEqual(response.data['teams'][0]['id'], 't1')

    @patch('apps.integrations.services.teams_service.list_channels')
    @patch('apps.integrations.api.teams.resolve_teams_auth')
    def test_teams_channels(self, mock_resolve, mock_list_channels):
        # 400 if Teams not connected
        mock_resolve.return_value = None
        response = self.client.get(reverse('teams_channels', kwargs={'team_id': 't1'}), {'workspace_id': str(self.workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        
        # Success
        mock_resolve.return_value = object()  # dummy auth
        mock_list_channels.return_value = (
            [{'id': 'c1', 'displayName': 'Channel 1'}],
            None
        )
        
        response = self.client.get(reverse('teams_channels', kwargs={'team_id': 't1'}), {'workspace_id': str(self.workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['channels']), 1)
        self.assertEqual(response.data['channels'][0]['name'], 'Channel 1')
        self.assertEqual(response.data['channels'][0]['id'], 'c1')

    @patch('apps.integrations.api.teams.resolve_teams_auth')
    def test_teams_set_default_channel(self, mock_resolve):
        # 400 if Teams not connected
        mock_resolve.return_value = None
        response = self.client.post(reverse('teams_set_default_channel'), {
            'workspace_id': str(self.workspace.id),
            'team_id': 't1',
            'channel_id': 'c1'
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        # Success
        class MockConnection:
            config = {}
            def save(self, update_fields):
                pass
        class MockAuth:
            connection = MockConnection()
            
        mock_resolve.return_value = MockAuth()
        
        response = self.client.post(reverse('teams_set_default_channel'), {
            'workspace_id': str(self.workspace.id),
            'team_id': 't1',
            'channel_id': 'c1'
        }, format='json')
        
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(MockAuth.connection.config['default_team_id'], 't1')
        self.assertEqual(MockAuth.connection.config['default_channel_id'], 'c1')

    @patch('apps.integrations.services.teams_service.send_message')
    @patch('apps.integrations.api.teams.resolve_teams_auth')
    def test_teams_test_notification(self, mock_resolve, mock_send):
        mock_resolve.return_value = object()  # dummy auth
        mock_send.return_value = ({'ts': '123'}, None)
        
        # Success
        response = self.client.post(reverse('teams_test_notification'), {
            'workspace_id': str(self.workspace.id),
            'channel_id': 'c1',
            'team_id': 't1'
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['sent'])
        
        # 400 if channel_id/team_id missing
        response = self.client.post(reverse('teams_test_notification'), {
            'workspace_id': str(self.workspace.id),
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        
        # 400 if Teams not connected
        mock_resolve.return_value = None
        response = self.client.post(reverse('teams_test_notification'), {
            'workspace_id': str(self.workspace.id),
            'channel_id': 'c1',
            'team_id': 't1'
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
