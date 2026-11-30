"""
Backfill leads.workspace_id from event, business card, team, or capturer membership.

Usage:
  python manage.py backfill_lead_workspace_ids --dry-run
  python manage.py backfill_lead_workspace_ids
"""

from django.core.management.base import BaseCommand

from apps.leads.models.lead import Lead
from apps.leads.services.lead_workspace import infer_lead_workspace


class Command(BaseCommand):
    help = 'Backfill nullable leads.workspace_id before making the column required.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Print actions without saving.',
        )

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        fixed = skipped = 0

        qs = Lead.objects.filter(workspace_id__isnull=True).select_related(
            'event__workspace',
            'business_card__workspace',
            'team__workspace',
            'captured_by',
        )

        for lead in qs.iterator():
            workspace, source = infer_lead_workspace(lead)
            if workspace is None:
                self.stdout.write(f'  SKIP lead {lead.id} — no workspace resolved')
                skipped += 1
                continue

            if dry_run:
                self.stdout.write(
                    f'  WOULD SET lead {lead.id} -> workspace {workspace.id} ({source})'
                )
            else:
                lead.workspace = workspace
                lead.workspace_assignment_source = source
                lead.save(update_fields=['workspace_id', 'workspace_assignment_source'])
            fixed += 1

        prefix = 'Dry run — ' if dry_run else ''
        self.stdout.write(self.style.SUCCESS(f'{prefix}Done — fixed: {fixed}, skipped: {skipped}'))
