"""Tests for integrations platform core (Phase 1)."""

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase, override_settings

from apps.integrations.credentials import CredentialVault
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.providers.registry import get_registry

User = get_user_model()


class CredentialVaultTests(TestCase):
    def test_round_trip(self):
        data = {'access_token': 'abc', 'refresh_token': 'xyz'}
        encrypted = CredentialVault.encrypt_json(data)
        self.assertNotIn('abc', encrypted)
        self.assertEqual(CredentialVault.decrypt_json(encrypted), data)

    def test_rejects_oversized_payload(self):
        big = {'key': 'x' * (16 * 1024)}
        with self.assertRaises(ValidationError):
            CredentialVault.encrypt_json(big)

    def test_empty_decrypt(self):
        self.assertEqual(CredentialVault.decrypt_json(''), {})

    def test_invalid_token_soft_fail(self):
        from apps.integrations.credentials import CredentialDecryptError
        from cryptography.fernet import Fernet

        other = Fernet.generate_key()
        blob = Fernet(other).encrypt(b'{"a":1}').decode()
        with self.assertRaises(CredentialDecryptError):
            CredentialVault.decrypt_json(blob)
        self.assertEqual(CredentialVault.decrypt_json(blob, raise_on_error=False), {})

    def test_previous_key_decrypts(self):
        from cryptography.fernet import Fernet

        old_key = Fernet.generate_key().decode()
        new_key = Fernet.generate_key().decode()
        blob = Fernet(old_key.encode()).encrypt(b'{"access_token":"tok"}').decode()

        with override_settings(FERNET_KEY=new_key, FERNET_KEY_PREVIOUS=old_key):
            self.assertEqual(
                CredentialVault.decrypt_json(blob),
                {'access_token': 'tok'},
            )
            reencrypted = CredentialVault.encrypt_json({'access_token': 'tok'})

        with override_settings(FERNET_KEY=new_key, FERNET_KEY_PREVIOUS=''):
            self.assertEqual(
                CredentialVault.decrypt_json(reencrypted),
                {'access_token': 'tok'},
            )


class ConnectionModelTests(TestCase):
    def setUp(self):
        from apps.workspaces.models import Workspace

        self.user = User.objects.create_user(email='conn@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Conn WS')

    def test_create_and_encrypt_credentials(self):
        conn = Connection.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            credentials={'access_token': 'tok', 'refresh_token': 'ref'},
            status=ConnectionStatus.CONNECTED,
        )
        conn.refresh_from_db()
        self.assertEqual(conn.credentials['access_token'], 'tok')

        from django.db import connection

        with connection.cursor() as cursor:
            cursor.execute(
                'SELECT credentials_encrypted FROM integration_connections WHERE id = %s',
                [conn.pk.hex],  # dash-less form matches on both SQLite and Postgres
            )
            raw = cursor.fetchone()[0]
        self.assertNotIn('tok', raw)

    def test_unique_workspace_provider_external_account(self):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='knowlarity',
            auth_type=AuthType.API_KEY,
            external_account_id='+15551234567',
            credentials={'sr_api_key': 'a', 'x_api_key': 'b'},
        )
        with self.assertRaises(Exception):
            Connection.objects.create(
                workspace=self.workspace,
                provider_key='knowlarity',
                auth_type=AuthType.API_KEY,
                external_account_id='+15551234567',
                credentials={'sr_api_key': 'c', 'x_api_key': 'd'},
            )

    def test_one_per_workspace_uses_empty_external_account_id(self):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            credentials={'access_token': 'x'},
        )
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            credentials={'access_token': 'y'},
        )
        self.assertEqual(Connection.objects.filter(workspace=self.workspace).count(), 2)


class ConnectorRegistryTests(TestCase):
    def setUp(self):
        get_registry.cache_clear()

    def tearDown(self):
        get_registry.cache_clear()

    def test_loads_every_provider_manifest(self):
        registry = get_registry()
        keys = {d.key for d in registry.list_all()}
        self.assertEqual(
            keys,
            {
                'calendly',
                'google-calendar',
                'hubspot',
                'attio',
                'chili-piper',
                'knowlarity',
                'microsoft-dynamics-365',
                'pipedrive',
                'salesforce',
                'slack',
                'zoho-crm',
                'teams',
                'microsoft-calendar',
                'gmail-mailbox',
                'outlook-mailbox',
                'linkedin',
            },
        )

    def test_catalog_includes_version(self):
        catalog = get_registry().catalog()
        self.assertIn('version', catalog)
        self.assertEqual(len(catalog['providers']), 16)

    def test_hubspot_definition(self):
        hubspot = get_registry().require('hubspot')
        self.assertEqual(hubspot.auth_type, 'oauth2')
        self.assertEqual(hubspot.cardinality, 'one_per_workspace')
        self.assertIn('sync_contacts', hubspot.capabilities)

    @override_settings(ENABLED_INTEGRATIONS='hubspot,calendly')
    def test_enabled_integrations_env_filter(self):
        registry = get_registry()
        enabled = {d.key for d in registry.list_all(include_disabled=False)}
        self.assertEqual(enabled, {'hubspot', 'calendly'})
        disabled = registry.require('pipedrive')
        self.assertFalse(disabled.enabled)
