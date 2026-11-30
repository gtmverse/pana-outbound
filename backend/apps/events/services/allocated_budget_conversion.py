"""Populate event allocated_budget_base at save time."""

from apps.expenses.services.base_amount_conversion import compute_locked_base_conversion

ALLOCATED_BUDGET_BASE_FIELDS = [
    "allocated_budget_base",
    "allocated_budget_exchange_rate",
    "allocated_budget_rate_date",
    "allocated_budget_base_currency_at_save",
]


def populate_allocated_budget_base(event, workspace) -> None:
    """Compute and set conversion fields on event (does not save)."""
    conversion = compute_locked_base_conversion(
        event.allocated_budget or 0,
        event.allocated_budget_currency or workspace.currency or "USD",
        workspace,
        rate_date=event.start_date,
        created_at=event.created_at,
    )
    event.allocated_budget_base = conversion["amount_base"]
    event.allocated_budget_exchange_rate = conversion["exchange_rate"]
    event.allocated_budget_rate_date = conversion["rate_date"]
    event.allocated_budget_base_currency_at_save = conversion[
        "base_currency_at_save"
    ]
