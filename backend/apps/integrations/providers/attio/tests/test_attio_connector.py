"""Tests for attio connector scaffold."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.integrations.models import Connection, OAuthState
from apps.integrations.providers.attio.provider import AttioConnector
from apps.integrations.providers.registry import get_registry
from apps.integrations.services import attio_attributes
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class AttioConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='attio@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='AttioConnector WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = AttioConnector()

    def test_manifest_registered(self):
        definition = get_registry().require('attio')
        self.assertEqual(definition.key, 'attio')
        self.assertEqual(definition.auth_type, 'oauth2')

    def _complete_connect(self, provision_result):
        state = 'state-token-123'
        OAuthState.create_state(
            state=state,
            user_id=str(self.user.pk),
            redirect_uri='https://app.example.com/auth/attio/callback',
            provider='attio',
            expires_in=600,
            workspace_id=str(self.workspace.id),
        )
        with patch(
            'apps.integrations.services.attio_service.exchange_code_for_tokens',
            return_value=({'access_token': 'at', 'refresh_token': 'rt', 'expires_in': 3600}, None),
        ), patch.object(
            attio_attributes, 'ensure_people_attributes', return_value=provision_result
        ) as mock_ensure:
            payload = self.connector.complete_connect(
                self.workspace, self.user, code='code-abc', state=state
            )
        return payload, mock_ensure

    def test_connect_provisions_custom_attributes(self):
        slug_map = {key: key for key in attio_attributes.CUSTOM_ATTRIBUTE_KEYS}
        payload, mock_ensure = self._complete_connect(
            {
                'slug_map': slug_map,
                'created': ['Lead Source'],
                'reused': ['Event Name'],
                'archived': ['Lead Status'],
                'errors': [],
            }
        )

        mock_ensure.assert_called_once_with('at')
        self.assertTrue(payload['connected'])
        self.assertEqual(payload['attributes']['created'], ['Lead Source'])
        self.assertEqual(payload['attributes']['reused'], ['Event Name'])
        self.assertEqual(payload['attributes']['archived'], ['Lead Status'])

        connection = Connection.objects.get(workspace=self.workspace, provider_key='attio')
        self.assertEqual(connection.config[attio_attributes.CONFIG_SLUG_MAP_KEY], slug_map)

    def test_connect_succeeds_when_provisioning_fails(self):
        with patch.object(
            attio_attributes, 'ensure_people_attributes', side_effect=RuntimeError('attio down')
        ):
            state = 'state-token-456'
            OAuthState.create_state(
                state=state,
                user_id=str(self.user.pk),
                redirect_uri='https://app.example.com/auth/attio/callback',
                provider='attio',
                expires_in=600,
                workspace_id=str(self.workspace.id),
            )
            with patch(
                'apps.integrations.services.attio_service.exchange_code_for_tokens',
                return_value=({'access_token': 'at', 'refresh_token': 'rt', 'expires_in': 3600}, None),
            ):
                payload = self.connector.complete_connect(
                    self.workspace, self.user, code='code-abc', state=state
                )

        self.assertTrue(payload['connected'])
        self.assertNotIn('attributes', payload)
        self.assertTrue(
            Connection.objects.filter(workspace=self.workspace, provider_key='attio').exists()
        )
