from django.core.management.base import BaseCommand

from apps.expenses.models import Budget
from apps.expenses.signals import _update_budget_stats


class Command(BaseCommand):
    help = "Recalculate budget totals and has_unconverted from expense amount_base"

    def add_arguments(self, parser):
        parser.add_argument("--workspace-id", type=str, default=None)

    def handle(self, *args, **options):
        qs = Budget.objects.select_related("event")
        if options["workspace_id"]:
            qs = qs.filter(workspace_id=options["workspace_id"])

        count = 0
        for budget in qs:
            if budget.event_id:
                _update_budget_stats(budget.event)
                count += 1

        self.stdout.write(
            self.style.SUCCESS(f"Recalculated {count} budget(s)")
        )
