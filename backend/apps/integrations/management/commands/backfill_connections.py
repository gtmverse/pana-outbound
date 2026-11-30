"""Backfill integration_connections from legacy provider tables."""

from django.core.management.base import BaseCommand

_PHASE12_PROVIDERS = frozenset({
    'google-calendar',
    'knowlarity',
    'hubspot',
    'pipedrive',
    'salesforce',
    'calendly',
})


class Command(BaseCommand):
    help = 'Mirror legacy integration rows into integration_connections'

    def add_arguments(self, parser):
        parser.add_argument(
            '--provider',
            default='hubspot',
            help='Provider key to backfill (default: hubspot)',
        )

    def handle(self, *args, **options):
        provider = options['provider']
        if provider in _PHASE12_PROVIDERS:
            self.stderr.write(
                f'{provider} legacy table was removed in Phase 12. '
                'Connections are created directly via connectors.'
            )
            return
        self.stderr.write(f'Unsupported provider: {provider}')
        self.stdout.write('No legacy providers remain to backfill.')
