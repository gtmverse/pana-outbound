"""Tests for microsoft-dynamics-365 connector scaffold."""

from unittest.mock import patch, MagicMock
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.integrations.providers.microsoft_dynamics_365.provider import MicrosoftDynamics365Connector
from apps.integrations.providers.registry import get_registry
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class MicrosoftDynamics365ConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='microsoft_dynamics_365@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='MicrosoftDynamics365Connector WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = MicrosoftDynamics365Connector()

    def test_manifest_registered(self):
        definition = get_registry().require('microsoft-dynamics-365')
        self.assertEqual(definition.key, 'microsoft-dynamics-365')
        self.assertEqual(definition.auth_type, 'oauth2')

    @override_settings(
        MICROSOFT_DYNAMICS_365_CLIENT_ID='test-client-id',
        MICROSOFT_DYNAMICS_365_CLIENT_SECRET='test-secret',
    )
    def test_start_connect_builds_url(self):
        res = self.connector.start_connect(
            workspace=self.workspace,
            user=self.user,
            redirect_uri='http://localhost/callback',
            app_domain='http://localhost',
            resource_url='https://myenv.crm.dynamics.com',
        )
        self.assertIn('auth_url', res)
        self.assertIn('https://login.microsoftonline.com/common/oauth2/v2.0/authorize', res['auth_url'])
        self.assertIn('client_id=test-client-id', res['auth_url'])
        self.assertIn('scope=openid+profile+offline_access+https%3A%2F%2Fmyenv.crm.dynamics.com%2F.default', res['auth_url'])

    @override_settings(
        MICROSOFT_DYNAMICS_365_CLIENT_ID='test-client-id',
        MICROSOFT_DYNAMICS_365_CLIENT_SECRET='test-secret',
    )
    def test_start_connect_builds_url_without_schema(self):
        res = self.connector.start_connect(
            workspace=self.workspace,
            user=self.user,
            redirect_uri='http://localhost/callback',
            app_domain='http://localhost',
            resource_url='myenv.crm.dynamics.com',
        )
        self.assertIn('auth_url', res)
        self.assertIn('scope=openid+profile+offline_access+https%3A%2F%2Fmyenv.crm.dynamics.com%2F.default', res['auth_url'])

    @override_settings(
        MICROSOFT_DYNAMICS_365_CLIENT_ID='test-client-id',
        MICROSOFT_DYNAMICS_365_CLIENT_SECRET='test-secret',
        MICROSOFT_DYNAMICS_365_REDIRECT_URI='http://localhost/callback',
    )
    @patch('requests.post')
    def test_complete_connect_exchanges_token(self, mock_post):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.json.return_value = {
            'access_token': 'abc-access',
            'refresh_token': 'xyz-refresh',
            'expires_in': 3600,
        }
        mock_post.return_value = mock_response

        provision_result = {'created': ['Event Name'], 'reused': [], 'errors': [], 'field_map': {}}
        with patch(
            'apps.integrations.services.dynamics_fields.provision', return_value=provision_result
        ) as mock_provision, patch(
            'apps.integrations.services.microsoft_dynamics_365_service.register_webhook',
            return_value=(True, None),
        ) as mock_register:
            res = self.connector.complete_connect(
                workspace=self.workspace,
                user=self.user,
                code='test-code',
                redirect_uri='http://localhost/callback',
                resource_url='https://myenv.crm.dynamics.com',
            )

        self.assertEqual(
            res,
            {
                'connected': True,
                'fields': {'created': ['Event Name'], 'reused': [], 'errors': [], 'fields': {}},
                'webhook_registered': True,
            },
        )
        # Connect registers the Dataverse webhook at the workspace's scoped URL.
        self.assertTrue(
            mock_register.call_args.args[1].endswith(
                f'/api/v1/integrations/webhooks/microsoft-dynamics-365/{self.workspace.id}/'
            )
        )
        mock_post.assert_called_once()
        # Connect provisions the event columns with the new access token.
        self.assertEqual(mock_provision.call_args.args[1], 'abc-access')
        
        # Verify connection created
        from apps.integrations.models import Connection
        conn = Connection.objects.get(workspace=self.workspace, provider_key='microsoft-dynamics-365')
        self.assertEqual(conn.credentials['access_token'], 'abc-access')
        self.assertEqual(conn.credentials['refresh_token'], 'xyz-refresh')
        self.assertEqual(conn.config['resource_url'], 'https://myenv.crm.dynamics.com')
