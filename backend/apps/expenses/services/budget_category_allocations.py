"""Normalize budget category_allocations to ExpenseCategory UUID keys."""

from __future__ import annotations

import uuid
from decimal import Decimal, InvalidOperation

from apps.expenses.models import ExpenseCategory
from apps.expenses.services.default_expense_categories import (
    ensure_default_expense_categories,
    resolve_category_name_alias,
)


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, TypeError, AttributeError):
        return False


def _to_amount(value) -> float:
    try:
        return float(Decimal(str(value)))
    except (InvalidOperation, TypeError, ValueError):
        return 0.0


def normalize_category_allocations(
    workspace,
    allocations: dict | None,
    *,
    ensure_defaults: bool = True,
) -> dict[str, float]:
    """
    Convert allocation map keys to ExpenseCategory UUIDs.

    Accepts either UUID keys or free-text category names (legacy).
    Unknown names create a custom active category in the workspace.
    """
    if not allocations:
        return {}

    if ensure_defaults:
        ensure_default_expense_categories(workspace)

    categories = list(
        ExpenseCategory.objects.filter(workspace=workspace, is_active=True)
    )
    by_id = {str(c.id): c for c in categories}
    by_name = {c.name.lower(): c for c in categories}

    normalized: dict[str, float] = {}
    for raw_key, raw_amount in allocations.items():
        key = str(raw_key).strip()
        if not key:
            continue
        amount = _to_amount(raw_amount)

        category = None
        if _is_uuid(key):
            category = by_id.get(key)
            if category is None:
                category = ExpenseCategory.objects.filter(
                    workspace=workspace, id=key
                ).first()
        else:
            resolved_name = resolve_category_name_alias(key)
            category = by_name.get(resolved_name.lower()) or by_name.get(key.lower())
            if category is None:
                category, _ = ExpenseCategory.objects.get_or_create(
                    workspace=workspace,
                    name=resolved_name,
                    defaults={
                        "description": "",
                        "color": "#6B7280",
                        "is_active": True,
                        "is_default": False,
                    },
                )
                by_id[str(category.id)] = category
                by_name[category.name.lower()] = category

        if category is None:
            continue

        cat_id = str(category.id)
        normalized[cat_id] = round(normalized.get(cat_id, 0.0) + amount, 2)

    return normalized


def remapped_budgets_for_workspace(workspace) -> int:
    """Normalize category_allocations on all budgets in a workspace. Returns count updated."""
    from apps.expenses.models import Budget

    updated = 0
    ensure_default_expense_categories(workspace)
    for budget in Budget.objects.filter(workspace=workspace).iterator():
        current = budget.category_allocations or {}
        if not current:
            continue
        normalized = normalize_category_allocations(
            workspace, current, ensure_defaults=False
        )
        if normalized != current:
            budget.category_allocations = normalized
            budget.save(update_fields=["category_allocations", "updated_at"])
            updated += 1
    return updated
