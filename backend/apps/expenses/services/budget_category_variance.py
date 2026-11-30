"""Allocated vs spent variance for budget category allocations."""

from __future__ import annotations

from decimal import Decimal

from apps.expenses.models import Expense, ExpenseCategory
from apps.expenses.models.expense import ExpenseStatus
from apps.expenses.services.budget_category_allocations import (
    normalize_category_allocations,
)
from apps.expenses.services.expense_roi_service import _get_category_breakdown


def get_budget_category_variance(budget, workspace_id: str | None = None) -> list[dict]:
    """
    Per-category allocated / spent / remaining for a budget's event.

    Allocation amounts are in the budget's currency (as stored).
    Spent amounts use converted amount_base (workspace rollup currency).
    """
    workspace_id = str(workspace_id or budget.workspace_id)
    raw_allocations = budget.category_allocations or {}
    allocations = normalize_category_allocations(
        budget.workspace,
        raw_allocations,
        ensure_defaults=False,
    )

    expenses = Expense.objects.filter(
        event_id=budget.event_id,
        workspace_id=budget.workspace_id,
    )
    spent_rows = _get_category_breakdown(
        expenses,
        workspace_id,
        status_filter=ExpenseStatus.APPROVED,
    )
    spent_by_id = {
        row["category_id"]: row
        for row in spent_rows
        if row.get("category_id")
    }
    uncategorized = next(
        (row for row in spent_rows if row.get("category_id") is None),
        None,
    )

    category_ids = set(allocations.keys()) | set(spent_by_id.keys())
    categories = {
        str(c.id): c
        for c in ExpenseCategory.objects.filter(
            workspace_id=budget.workspace_id,
            id__in=category_ids,
        )
    }

    result: list[dict] = []
    for cat_id in category_ids:
        cat = categories.get(cat_id)
        allocated = Decimal(str(allocations.get(cat_id, 0) or 0))
        spent_row = spent_by_id.get(cat_id) or {}
        spent = Decimal(str(spent_row.get("amount", 0) or 0))
        remaining = allocated - spent
        if allocated > 0 and spent > allocated:
            status = "over"
        elif allocated > 0 and spent == 0:
            status = "unspent"
        elif allocated > 0:
            status = "under" if remaining > 0 else "on_track"
        elif spent > 0:
            status = "unallocated_spend"
        else:
            status = "empty"

        result.append(
            {
                "category_id": cat_id,
                "category_name": cat.name if cat else (spent_row.get("category_name") or "Unknown"),
                "color": cat.color if cat else (spent_row.get("color") or "#6B7280"),
                "allocated": float(allocated),
                "spent": float(spent),
                "remaining": float(remaining),
                "expense_count": int(spent_row.get("expense_count") or 0),
                "status": status,
            }
        )

    result.sort(key=lambda row: (-row["allocated"], -row["spent"], row["category_name"]))

    if uncategorized and float(uncategorized.get("amount") or 0) > 0:
        result.append(
            {
                "category_id": None,
                "category_name": "Uncategorized",
                "color": "#9CA3AF",
                "allocated": 0.0,
                "spent": float(uncategorized["amount"]),
                "remaining": -float(uncategorized["amount"]),
                "expense_count": int(uncategorized.get("expense_count") or 0),
                "status": "uncategorized",
            }
        )

    return result
