"""
Long-running worker that connects to Knowlarity's SSE stream and creates leads on call end.

Usage:
  python manage.py consume_knowlarity_stream
  python manage.py consume_knowlarity_stream --workspace-id=<uuid>
"""

import logging
import time
import traceback

from django.core.management.base import BaseCommand

from apps.integrations.api.knowlarity import consume_stream_for_connection
from apps.integrations.models import Connection, ConnectionStatus

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = 'Consume Knowlarity notification stream and create leads on HANGUP/CDR events'

    def add_arguments(self, parser):
        parser.add_argument(
            '--workspace-id',
            type=str,
            help='Limit to a single workspace UUID',
        )
        parser.add_argument(
            '--sleep-seconds',
            type=int,
            default=5,
            help='Seconds to wait before reconnecting after stream disconnect',
        )

    def handle(self, *args, **options):
        workspace_id = options.get('workspace_id')
        sleep_seconds = options['sleep_seconds']

        qs = Connection.objects.filter(
            provider_key='knowlarity',
            status=ConnectionStatus.CONNECTED,
        ).select_related('workspace')
        if workspace_id:
            qs = qs.filter(workspace_id=workspace_id)

        connections = list(qs)
        if not connections:
            self.stderr.write('No active Knowlarity connections found.')
            return

        self.stdout.write(f'Listening for {len(connections)} Knowlarity connection(s)...')

        while True:
            for connection in connections:
                label = f'{connection.workspace.name} ({connection.external_account_id})'
                try:
                    processed = consume_stream_for_connection(connection)
                    self.stdout.write(f'{label}: stream closed after {processed} call-end event(s)')
                except KeyboardInterrupt:
                    self.stdout.write('Stopped.')
                    return
                except Exception as exc:
                    logger.exception('Knowlarity stream error for %s', label)
                    self.stderr.write(f'{label}: {exc}\n{traceback.format_exc()}')

            self.stdout.write(f'Reconnecting in {sleep_seconds}s...')
            time.sleep(sleep_seconds)
