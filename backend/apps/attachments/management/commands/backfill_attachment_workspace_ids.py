"""
Backfill attachments.workspace_id from s3_key prefix.

Usage:
  python manage.py backfill_attachment_workspace_ids --dry-run
  python manage.py backfill_attachment_workspace_ids
"""

import re

from django.core.management.base import BaseCommand

from apps.attachments.models import Attachment


class Command(BaseCommand):
    help = 'Backfill attachments.workspace_id from mathiverse/{workspace_id}/ S3 keys.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Print actions without saving.',
        )

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        pattern = re.compile(r'mathiverse/([0-9a-f-]{36})/')
        fixed = skipped = 0

        for attachment in Attachment.objects.filter(workspace_id__isnull=True).iterator():
            match = pattern.search(attachment.s3_key or '')
            if not match:
                skipped += 1
                continue

            workspace_id = match.group(1)
            if dry_run:
                self.stdout.write(
                    f'  WOULD SET attachment {attachment.id} -> workspace {workspace_id}'
                )
            else:
                attachment.workspace_id = workspace_id
                attachment.save(update_fields=['workspace_id'])
            fixed += 1

        prefix = 'Dry run — ' if dry_run else ''
        self.stdout.write(self.style.SUCCESS(f'{prefix}Done — fixed: {fixed}, skipped: {skipped}'))
