"""Scaffold a new integration provider connector plugin."""

from __future__ import annotations

import re
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.integrations.providers.registry import PROVIDERS_DIR
from apps.integrations.scaffold_templates import (
    build_manifest,
    key_to_class_name,
    key_to_env_prefix,
    key_to_folder,
    manifest_json,
    next_steps,
    provider_api_key,
    provider_oauth2,
    test_module,
)

LOADER_PATH = Path(__file__).resolve().parents[1] / 'providers' / 'loader.py'
KEY_PATTERN = re.compile(r'^[a-z][a-z0-9-]{1,62}[a-z0-9]$')


class Command(BaseCommand):
    help = 'Scaffold manifest, connector class, and tests for a new integration provider'

    def add_arguments(self, parser):
        parser.add_argument('key', help='Provider key (e.g. acme-crm)')
        parser.add_argument('--name', required=True, help='Display name (e.g. Acme CRM)')
        parser.add_argument(
            '--auth-type',
            choices=['oauth2', 'api_key'],
            default='oauth2',
            help='Authentication model (default: oauth2)',
        )
        parser.add_argument(
            '--category',
            choices=['crm', 'calendar', 'telephony', 'other'],
            default='crm',
            help='Catalog category (default: crm)',
        )
        parser.add_argument(
            '--capability',
            action='append',
            dest='capabilities',
            default=[],
            help='Capability flag (repeatable). Defaults based on auth type.',
        )
        parser.add_argument(
            '--register',
            action='store_true',
            help='Append connector class path to providers/loader.py',
        )
        parser.add_argument(
            '--output-dir',
            default='',
            help='Override providers root (for tests only)',
        )
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Print files that would be created without writing',
        )
        parser.add_argument(
            '--force',
            action='store_true',
            help='Overwrite existing provider folder',
        )

    def handle(self, *args, **options):
        key = options['key'].strip().lower()
        if not KEY_PATTERN.match(key):
            raise CommandError(
                'Key must be 3–64 chars, lowercase letters/digits/hyphens, '
                'start with a letter, not end with hyphen'
            )

        folder = key_to_folder(key)
        class_name = key_to_class_name(key)
        env_prefix = key_to_env_prefix(key)
        providers_root = Path(options['output_dir']) if options['output_dir'] else PROVIDERS_DIR
        provider_dir = providers_root / folder

        capabilities = options['capabilities'] or self._default_capabilities(options['auth_type'])
        manifest = build_manifest(
            key=key,
            name=options['name'],
            category=options['category'],
            auth_type=options['auth_type'],
            capabilities=capabilities,
        )

        files = {
            provider_dir / 'manifest.json': manifest_json(manifest),
            provider_dir / '__init__.py': '',
            provider_dir / 'provider.py': (
                provider_oauth2(key, class_name)
                if options['auth_type'] == 'oauth2'
                else provider_api_key(key, class_name)
            ),
            provider_dir / 'tests' / '__init__.py': '',
            provider_dir / 'tests' / f'test_{folder}_connector.py': test_module(
                key, class_name, options['auth_type']
            ),
        }

        if provider_dir.exists() and any(provider_dir.iterdir()) and not options['force']:
            raise CommandError(
                f'{provider_dir} already exists. Pass --force to overwrite scaffold files.'
            )

        if options['dry_run']:
            self.stdout.write(self.style.WARNING('Dry run — no files written'))
            for path in files:
                self.stdout.write(f'  would create {path}')
        else:
            for path, content in files.items():
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding='utf-8')
                self.stdout.write(self.style.SUCCESS(f'Created {path}'))

        if options['register'] and not options['dry_run']:
            if options['output_dir']:
                raise CommandError('--register cannot be used with --output-dir')
            self._register_loader(key, folder, class_name)

        self.stdout.write('')
        self.stdout.write(
            next_steps(key, class_name, options['auth_type'], env_prefix, folder)
        )

    @staticmethod
    def _default_capabilities(auth_type: str) -> list[str]:
        if auth_type == 'api_key':
            return ['receive_webhooks']
        return ['sync_contacts', 'receive_webhooks']

    def _register_loader(self, key: str, folder: str, class_name: str) -> None:
        text = LOADER_PATH.read_text(encoding='utf-8')
        entry = f"    '{key}': 'apps.integrations.providers.{folder}.provider.{class_name}',\n"
        marker = 'CONNECTOR_CLASS_PATHS: dict[str, str] = {'

        if f"'{key}':" in text:
            self.stdout.write(self.style.WARNING(f'loader.py already registers {key}'))
            return

        start = text.find(marker)
        if start == -1:
            raise CommandError('Could not find CONNECTOR_CLASS_PATHS in loader.py')

        brace_start = text.find('{', start)
        depth = 0
        insert_at = None
        for index in range(brace_start, len(text)):
            char = text[index]
            if char == '{':
                depth += 1
            elif char == '}':
                depth -= 1
                if depth == 0:
                    insert_at = index
                    break

        if insert_at is None:
            raise CommandError('Could not parse CONNECTOR_CLASS_PATHS block')

        updated = text[:insert_at] + entry + text[insert_at:]
        LOADER_PATH.write_text(updated, encoding='utf-8')
        self.stdout.write(self.style.SUCCESS(f'Registered {key} in providers/loader.py'))
