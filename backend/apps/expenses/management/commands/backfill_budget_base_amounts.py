from django.core.management.base import BaseCommand

from apps.events.models import Event
from apps.events.services.allocated_budget_conversion import (
    ALLOCATED_BUDGET_BASE_FIELDS,
    populate_allocated_budget_base,
)
from apps.expenses.models import Budget
from apps.expenses.services.budget_conversion import BUDGET_BASE_FIELDS
from apps.expenses.services.currency_aggregation import get_enabled_currency_codes


def _legacy_event_allocated_currency(event, workspace) -> str:
    stored = getattr(event, "allocated_budget_currency", None)
    if stored and str(stored).strip():
        return str(stored).strip().upper()
    base = (workspace.currency or "USD").upper()
    enabled = get_enabled_currency_codes(workspace.id)
    if base != "USD" and "USD" in enabled:
        return "USD"
    return base


class Command(BaseCommand):
    help = "Backfill locked base amounts for budgets and event allocated budgets"

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true")
        parser.add_argument("--workspace-id", type=str, default=None)

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        workspace_id = options.get("workspace_id")

        budget_qs = Budget.objects.select_related("workspace")
        event_qs = Event.objects.select_related("workspace").filter(
            allocated_budget__gt=0,
        )
        if workspace_id:
            budget_qs = budget_qs.filter(workspace_id=workspace_id)
            event_qs = event_qs.filter(workspace_id=workspace_id)

        budget_updated = budget_skipped = 0
        for budget in budget_qs:
            if budget.total_budget_base is not None:
                budget_skipped += 1
                continue
            workspace = budget.workspace
            if not workspace:
                budget_skipped += 1
                continue
            if dry_run:
                self.stdout.write(f"  WOULD backfill budget {budget.id}")
                budget_updated += 1
                continue
            from apps.expenses.services.budget_conversion import (
                populate_budget_base_amount,
            )

            populate_budget_base_amount(budget, workspace)
            budget.save(update_fields=BUDGET_BASE_FIELDS)
            budget_updated += 1

        event_updated = event_skipped = 0
        for event in event_qs:
            if event.allocated_budget_base is not None:
                event_skipped += 1
                continue
            if Budget.objects.filter(event=event).exists():
                event_skipped += 1
                continue
            workspace = event.workspace
            if not workspace:
                event_skipped += 1
                continue
            if not event.allocated_budget_currency:
                event.allocated_budget_currency = _legacy_event_allocated_currency(
                    event, workspace
                )
            if dry_run:
                self.stdout.write(f"  WOULD backfill event {event.id}")
                event_updated += 1
                continue
            populate_allocated_budget_base(event, workspace)
            event.save(
                update_fields=ALLOCATED_BUDGET_BASE_FIELDS
                + ["allocated_budget_currency"]
            )
            event_updated += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Budgets: {budget_updated} updated, {budget_skipped} skipped. "
                f"Events: {event_updated} updated, {event_skipped} skipped."
            )
        )
