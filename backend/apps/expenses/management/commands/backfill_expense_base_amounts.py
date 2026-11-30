from datetime import date
from decimal import Decimal

from django.core.management.base import BaseCommand

from apps.expenses.models import Expense
from apps.expenses.services.exchange_rate_service import convert


class Command(BaseCommand):
    help = "Backfill amount_base for expenses missing conversion"

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true")
        parser.add_argument("--limit", type=int, default=None)

    def handle(self, *args, **options):
        qs = Expense.objects.filter(
            amount_base__isnull=True,
        ).select_related("workspace", "event__workspace")

        if options["limit"]:
            qs = qs[: options["limit"]]

        updated = skipped = 0

        for expense in qs:
            workspace = expense.workspace
            if not workspace:
                self.stdout.write(f"  SKIP {expense.id} — no workspace")
                skipped += 1
                continue

            base_currency = (workspace.currency or "USD").upper()
            expense_currency = (expense.currency or "USD").upper()

            if expense_currency == base_currency:
                expense.amount_base = expense.amount
                expense.exchange_rate = Decimal("1")
                expense.base_currency_at_save = base_currency
                expense.rate_date = expense.spent_from or date.today()
                expense.manual_exchange_rate = False
            else:
                rate_date = expense.spent_from
                if not rate_date and expense.created_at:
                    rate_date = expense.created_at.date()
                if not rate_date:
                    rate_date = date.today()

                amount_base, rate = convert(
                    expense.amount,
                    expense_currency,
                    base_currency,
                    rate_date,
                )
                if amount_base is None:
                    self.stdout.write(
                        f"  SKIP {expense.id} — no rate for "
                        f"{expense_currency}/{base_currency}"
                    )
                    skipped += 1
                    continue

                expense.amount_base = amount_base
                expense.exchange_rate = rate
                expense.base_currency_at_save = base_currency
                expense.rate_date = rate_date
                expense.manual_exchange_rate = False

            if not options["dry_run"]:
                expense.save(
                    update_fields=[
                        "amount_base",
                        "exchange_rate",
                        "rate_date",
                        "base_currency_at_save",
                        "manual_exchange_rate",
                    ]
                )
            updated += 1

        prefix = "[dry-run] " if options["dry_run"] else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{prefix}Done — updated: {updated}, skipped: {skipped}"
            )
        )
