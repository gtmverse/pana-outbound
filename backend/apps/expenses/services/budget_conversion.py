"""Populate budget total_budget_base from workspace base currency and FX rates."""

from decimal import Decimal

from .base_amount_conversion import compute_locked_base_conversion
from .currency_aggregation import get_workspace_base_currency
from .exchange_rate_service import convert

BUDGET_BASE_FIELDS = [
    "total_budget_base",
    "exchange_rate",
    "rate_date",
    "base_currency_at_save",
]


def populate_budget_base_amount(budget, workspace) -> None:
    """Compute and set conversion fields on budget (does not save)."""
    conversion = compute_locked_base_conversion(
        budget.total_budget or 0,
        budget.currency or "USD",
        workspace,
        created_at=budget.created_at,
    )
    budget.total_budget_base = conversion["amount_base"]
    budget.exchange_rate = conversion["exchange_rate"]
    budget.rate_date = conversion["rate_date"]
    budget.base_currency_at_save = conversion["base_currency_at_save"]


def resolve_effective_budget_base(budget, workspace_id) -> Decimal | None:
    """
    Budget total in the workspace's current base currency.

    Uses locked total_budget_base when it matches current base; otherwise live FX.
    """
    base = get_workspace_base_currency(workspace_id)
    amount = budget.total_budget or Decimal("0")
    from_c = (budget.currency or "USD").upper()
    stored_base = budget.total_budget_base
    stored_ccy = (budget.base_currency_at_save or "").upper()

    if stored_base is not None and stored_ccy == base:
        return stored_base

    if from_c == base:
        return amount

    rate_date = budget.rate_date
    if not rate_date and budget.created_at:
        rate_date = budget.created_at.date()
    converted, _ = convert(amount, from_c, base, rate_date)
    return converted
