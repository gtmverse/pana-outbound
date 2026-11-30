"""Seed default expense categories and remap legacy budget allocation keys."""

from django.core.management.base import BaseCommand

from apps.expenses.services.budget_category_allocations import remapped_budgets_for_workspace
from apps.expenses.services.default_expense_categories import (
    ensure_default_expense_categories,
)
from apps.workspaces.models import Workspace


class Command(BaseCommand):
    help = (
        "Ensure predefined expense categories exist for each workspace "
        "and remap budget category_allocations to category UUID keys."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--workspace-id",
            type=str,
            help="Only process a single workspace",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would change without writing",
        )

    def handle(self, *args, **options):
        workspace_id = options.get("workspace_id")
        dry_run = options.get("dry_run")

        qs = Workspace.objects.all().order_by("created_at")
        if workspace_id:
            qs = qs.filter(id=workspace_id)

        workspaces = list(qs)
        if not workspaces:
            self.stdout.write(self.style.WARNING("No workspaces found."))
            return

        total_remapped = 0
        for workspace in workspaces:
            if dry_run:
                existing = workspace.expense_categories.filter(is_default=True).count()
                self.stdout.write(
                    f"[dry-run] {workspace.name}: {existing} default categories already present"
                )
                continue

            ensure_default_expense_categories(workspace)
            remapped = remapped_budgets_for_workspace(workspace)
            total_remapped += remapped
            self.stdout.write(
                f"{workspace.name}: defaults ensured, {remapped} budget(s) remapped"
            )

        if dry_run:
            self.stdout.write(self.style.SUCCESS(f"Dry run complete ({len(workspaces)} workspace(s))."))
        else:
            self.stdout.write(
                self.style.SUCCESS(
                    f"Done. Processed {len(workspaces)} workspace(s); "
                    f"remapped {total_remapped} budget(s)."
                )
            )
