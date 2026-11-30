"""Populate expense amount_base from workspace base currency and FX rates."""

from datetime import date
from decimal import Decimal

from .base_amount_conversion import compute_locked_base_conversion

BASE_AMOUNT_FIELDS = [
    "amount_base",
    "exchange_rate",
    "rate_date",
    "base_currency_at_save",
    "manual_exchange_rate",
]


def populate_expense_base_amount(expense, workspace) -> None:
    """Compute and set conversion fields on expense (does not save)."""
    expense_currency = (expense.currency or "USD").upper()
    base_currency = (workspace.currency or "USD").upper()
    expense.base_currency_at_save = base_currency

    if expense.manual_exchange_rate and expense.exchange_rate:
        expense.amount_base = (expense.amount * expense.exchange_rate).quantize(
            Decimal("0.01")
        )
        expense.rate_date = expense.rate_date or expense.spent_from or date.today()
        return

    conversion = compute_locked_base_conversion(
        expense.amount or Decimal("0"),
        expense_currency,
        workspace,
        rate_date=expense.spent_from,
        created_at=expense.created_at,
    )
    expense.amount_base = conversion["amount_base"]
    expense.exchange_rate = conversion["exchange_rate"]
    expense.rate_date = conversion["rate_date"]
    expense.base_currency_at_save = conversion["base_currency_at_save"]
    if expense.amount_base is not None and not expense.manual_exchange_rate:
        expense.manual_exchange_rate = False
    elif expense.amount_base is None and not expense.manual_exchange_rate:
        expense.exchange_rate = None
