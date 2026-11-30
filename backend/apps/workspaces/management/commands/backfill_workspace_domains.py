"""
One-time backfill: set workspace.domain for owners who completed onboarding
before domain-claiming shipped.

Usage:
  python manage.py backfill_workspace_domains
  python manage.py backfill_workspace_domains --dry-run
"""

from django.core.management.base import BaseCommand

from apps.workspaces.models import Workspace
from apps.workspaces.services.domain_claim import (
    assign_workspace_domain_claim,
    owner_completed_onboarding,
)


class Command(BaseCommand):
    help = "Set workspace.domain from owner email for eligible workspaces."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Print actions without saving.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        updated = 0
        skipped = 0

        qs = Workspace.objects.select_related("owner").all()
        for ws in qs:
            if ws.domain:
                skipped += 1
                continue
            if not ws.owner_id:
                skipped += 1
                continue
            if not owner_completed_onboarding(ws.owner):
                skipped += 1
                continue

            dom_before = ws.domain
            if dry_run:
                self.stdout.write(
                    f"[dry-run] Would claim domain for workspace {ws.id} ({ws.name})"
                )
                updated += 1
                continue

            assign_workspace_domain_claim(ws, ws.owner)
            ws.refresh_from_db()
            if ws.domain and ws.domain != dom_before:
                updated += 1
                self.stdout.write(
                    self.style.SUCCESS(
                        f"Set domain {ws.domain!r} on workspace {ws.id} ({ws.name})"
                    )
                )
            else:
                skipped += 1

        self.stdout.write(
            self.style.WARNING(
                f"Done. Updated: {updated}, skipped (already set / not eligible): {skipped}"
            )
        )
