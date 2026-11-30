"""Create Budget rows for events that have allocated_budget but no Budget."""

from django.core.management.base import BaseCommand

from apps.expenses.services.event_budget_sync import backfill_budgets_for_workspace


class Command(BaseCommand):
    help = (
        "Create missing 1:1 Budget records for events with allocated_budget set. "
        "Skips events that already have a Budget."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--workspace-id",
            type=str,
            default=None,
            help="Limit to a single workspace UUID",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Count rows that would be created without writing",
        )

    def handle(self, *args, **options):
        result = backfill_budgets_for_workspace(
            options.get("workspace_id"),
            dry_run=bool(options.get("dry_run")),
        )
        prefix = "Would create" if result["dry_run"] else "Created"
        self.stdout.write(
            self.style.SUCCESS(
                f"{prefix} {result['created']} budget(s); "
                f"skipped {result['skipped']} (already linked)."
            )
        )
