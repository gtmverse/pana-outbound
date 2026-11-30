"""Tests for scaffold_connector management command."""

import shutil
import tempfile
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from apps.integrations.scaffold_templates import key_to_class_name, key_to_folder


class ScaffoldConnectorCommandTests(TestCase):
    def setUp(self):
        self.temp_root = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.temp_root, ignore_errors=True)

    def test_creates_oauth2_scaffold(self):
        out = StringIO()
        call_command(
            'scaffold_connector',
            'demo-crm',
            '--name=Demo CRM',
            '--auth-type=oauth2',
            '--output-dir',
            str(self.temp_root),
            stdout=out,
        )
        folder = self.temp_root / key_to_folder('demo-crm')
        self.assertTrue((folder / 'manifest.json').exists())
        self.assertTrue((folder / 'provider.py').exists())
        self.assertTrue((folder / 'tests' / 'test_demo_crm_connector.py').exists())

        manifest = (folder / 'manifest.json').read_text(encoding='utf-8')
        self.assertIn('"key": "demo-crm"', manifest)
        self.assertIn('"auth_type": "oauth2"', manifest)

        provider = (folder / 'provider.py').read_text(encoding='utf-8')
        class_name = key_to_class_name('demo-crm')
        self.assertIn(f'class {class_name}(OAuth2Connector)', provider)
        self.assertIn('connection_service.upsert_connection', provider)

    def test_creates_api_key_scaffold(self):
        call_command(
            'scaffold_connector',
            'demo-phone',
            '--name=Demo Phone',
            '--auth-type=api_key',
            '--category=telephony',
            '--output-dir',
            str(self.temp_root),
        )
        folder = self.temp_root / key_to_folder('demo-phone')
        manifest = (folder / 'manifest.json').read_text(encoding='utf-8')
        self.assertIn('"auth_type": "api_key"', manifest)
        provider = (folder / 'provider.py').read_text(encoding='utf-8')
        self.assertIn('ApiKeyConnector', provider)

    def test_refuses_existing_without_force(self):
        folder = self.temp_root / 'demo_crm'
        folder.mkdir(parents=True)
        (folder / 'manifest.json').write_text('{}', encoding='utf-8')

        with self.assertRaises(CommandError):
            call_command(
                'scaffold_connector',
                'demo-crm',
                '--name=Demo CRM',
                '--output-dir',
                str(self.temp_root),
            )

    def test_rejects_invalid_key(self):
        with self.assertRaises(CommandError):
            call_command('scaffold_connector', 'Bad Key', '--name=Bad')

    def test_register_appends_loader_entry(self):
        providers_dir = self.temp_root / 'providers'
        loader_copy = self.temp_root / 'loader.py'
        loader_copy.write_text(
            '''CONNECTOR_CLASS_PATHS: dict[str, str] = {
    'hubspot': 'apps.integrations.providers.hubspot.provider.HubSpotConnector',
}
''',
            encoding='utf-8',
        )
        with patch(
            'apps.integrations.management.commands.scaffold_connector.PROVIDERS_DIR',
            providers_dir,
        ), patch(
            'apps.integrations.management.commands.scaffold_connector.LOADER_PATH',
            loader_copy,
        ):
            call_command(
                'scaffold_connector',
                'demo-crm',
                '--name=Demo CRM',
                '--register',
            )

        updated = loader_copy.read_text(encoding='utf-8')
        self.assertIn("'demo-crm':", updated)
        self.assertIn('DemoCrmConnector', updated)
