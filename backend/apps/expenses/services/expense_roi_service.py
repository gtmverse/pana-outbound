"""
Expense ROI service - aggregates expenses by category for event and workspace levels.
"""

from collections import defaultdict
from decimal import Decimal

from django.db.models import Q, Sum

from ..models import Budget, Expense, ExpenseCategory, ExpenseItem
from ..models.expense import ExpenseStatus
from .currency_aggregation import (
    build_currency_guard_metadata,
    build_unconverted_metadata,
    get_enabled_currency_codes,
    get_workspace_base_currency,
    resolve_effective_amount_base,
    sum_amount_base,
)
from .exchange_rate_service import convert


def _expense_base_amount(expense, workspace_id: str) -> Decimal:
    resolved = resolve_effective_amount_base(expense, workspace_id)
    if resolved is not None:
        return resolved
    return Decimal("0")


def _item_base_amount(expense, item, workspace_id: str) -> Decimal:
    expense_base = _expense_base_amount(expense, workspace_id)
    if expense_base == 0:
        return Decimal("0")
    expense_total = expense.amount or Decimal("0")
    if expense_total <= 0:
        return Decimal("0")
    item_amount = item.amount or Decimal("0")
    return (expense_base * item_amount / expense_total).quantize(Decimal("0.01"))


def _get_category_breakdown(expenses_queryset, workspace_id: str, status_filter=None):
    """
    Aggregate converted expense amounts by category (amount_base).
    """
    category_totals = defaultdict(lambda: {"amount": Decimal("0"), "expense_count": 0})
    uncategorized_amount = Decimal("0")
    uncategorized_count = 0

    base_filter = Q()
    if status_filter:
        base_filter &= Q(status=status_filter)

    for expense in expenses_queryset.filter(base_filter).prefetch_related(
        "items", "category"
    ):
        if resolve_effective_amount_base(expense, workspace_id) is None:
            continue
        items = list(expense.items.all())
        if not items:
            cat = expense.category
            amount = _expense_base_amount(expense, workspace_id)
            if cat:
                key = str(cat.id)
                category_totals[key]["amount"] += amount
                category_totals[key]["expense_count"] += 1
            else:
                uncategorized_amount += amount
                uncategorized_count += 1
        else:
            for item in items:
                cat = item.category or expense.category
                amount = _item_base_amount(expense, item, workspace_id)
                if cat:
                    key = str(cat.id)
                    category_totals[key]["amount"] += amount
                    category_totals[key]["expense_count"] += 1
                else:
                    uncategorized_amount += amount
                    uncategorized_count += 1

    category_ids = list(category_totals.keys())
    categories_map = {
        str(c.id): c for c in ExpenseCategory.objects.filter(id__in=category_ids)
    }

    result = []
    for cat_id, data in category_totals.items():
        cat = categories_map.get(cat_id)
        result.append(
            {
                "category_id": cat_id,
                "category_name": cat.name if cat else "Unknown",
                "color": cat.color if cat else "#6B7280",
                "amount": float(data["amount"]),
                "expense_count": data["expense_count"],
            }
        )

    if uncategorized_amount > 0:
        result.append(
            {
                "category_id": None,
                "category_name": "Uncategorized",
                "color": "#9CA3AF",
                "amount": float(uncategorized_amount),
                "expense_count": uncategorized_count,
            }
        )

    return result


def _add_percentages(result_list, total):
    if total <= 0:
        return result_list
    for r in result_list:
        r["percentage"] = round((r["amount"] / total) * 100, 1)
    return result_list


def get_currency_breakdown(event, workspace) -> list[dict]:
    """
    Per-original-currency breakdown for approved event expenses.
    """
    if not event:
        return []

    workspace_id = str(workspace.id)
    base_currency = (workspace.currency or "USD").upper()
    expenses = Expense.objects.filter(
        event=event,
        status=ExpenseStatus.APPROVED,
    ).only(
        "amount",
        "currency",
        "amount_base",
        "base_currency_at_save",
        "spent_from",
        "created_at",
    )

    buckets: dict[str, dict] = {}
    for expense in expenses:
        currency = (expense.currency or base_currency).upper()
        if currency not in buckets:
            buckets[currency] = {
                "total_original": Decimal("0"),
                "total_base": Decimal("0"),
                "count": 0,
            }
        buckets[currency]["total_original"] += expense.amount or Decimal("0")
        buckets[currency]["count"] += 1
        effective = resolve_effective_amount_base(expense, workspace_id)
        if effective is not None:
            buckets[currency]["total_base"] += effective

    result = []
    for currency, data in sorted(
        buckets.items(),
        key=lambda item: item[1]["total_base"],
        reverse=True,
    ):
        result.append(
            {
                "currency": currency,
                "total_original": float(data["total_original"]),
                "total_base": float(data["total_base"]),
                "count": data["count"],
                "is_base": currency == base_currency,
            }
        )
    return result


def _legacy_allocated_budget_currency(event, workspace_id: str, base_currency: str) -> str:
    """Best-effort currency for event.allocated_budget saved before currency was tracked."""
    stored = getattr(event, "allocated_budget_currency", None)
    if stored and str(stored).strip():
        return str(stored).strip().upper()

    enabled = get_enabled_currency_codes(workspace_id)
    if base_currency != "USD" and "USD" in enabled:
        return "USD"
    return base_currency


def _resolve_allocated_budget_rollup(event, budget, workspace_id: str) -> dict:
    """
    Return allocated budget rollups using locked-at-save base amounts.
    Spend rollups use amount_base; allocated budget uses total_budget_base /
    allocated_budget_base (same pattern as expenses).
    """
    base_currency = get_workspace_base_currency(workspace_id)

    if budget:
        from .budget_conversion import resolve_effective_budget_base

        allocated_raw = budget.total_budget or Decimal("0")
        allocated_currency = (budget.currency or "USD").upper()
        allocated_base = resolve_effective_budget_base(budget, workspace_id)
    else:
        allocated_raw = event.allocated_budget or Decimal("0")
        allocated_currency = _legacy_allocated_budget_currency(
            event, workspace_id, base_currency
        )
        allocated_base = event.allocated_budget_base

    allocated_unconverted = False
    if allocated_base is None:
        if allocated_currency == base_currency:
            allocated_base = allocated_raw
        elif budget is not None:
            allocated_unconverted = True
            allocated_base = Decimal("0")
        else:
            rate_date = event.start_date
            if not rate_date and event.created_at:
                rate_date = event.created_at.date()
            converted, _ = convert(
                allocated_raw,
                allocated_currency,
                base_currency,
                rate_date,
            )
            if converted is not None:
                allocated_base = converted
            else:
                allocated_unconverted = True
                allocated_base = Decimal("0")

    return {
        "allocated_budget": float(allocated_base),
        "allocated_budget_original": float(allocated_raw),
        "allocated_budget_currency": allocated_currency,
        "allocated_budget_unconverted": allocated_unconverted,
    }


def resolve_event_budget_display(event, budget=None) -> dict:
    """
    Resolved allocated budget and approved spend for event list/detail UI.
    Prefers Budget record over Event.allocated_budget (matches Expenses tab / ROI).
    """
    workspace_id = str(event.workspace_id)
    if budget is None:
        budget = getattr(event, "budget", None)
    allocated = _resolve_allocated_budget_rollup(event, budget, workspace_id)

    # Prefer list/detail annotation to avoid N+1 expense scans on event lists.
    annotated_spend = event.__dict__.get("_actual_expenses_sum")
    if annotated_spend is not None:
        total_spend = float(annotated_spend)
    else:
        total_spend = float(
            sum_amount_base(
                Expense.objects.filter(event=event, workspace_id=workspace_id),
                ExpenseStatus.APPROVED,
                workspace_id=workspace_id,
            )
        )

    allocated_amount = allocated["allocated_budget"]
    return {
        **allocated,
        "effective_allocated_budget": allocated_amount,
        "total_spend": total_spend,
        "base_currency": get_workspace_base_currency(workspace_id),
        "remaining_budget": max(allocated_amount - total_spend, 0.0),
    }


def _sum_budget_base(workspace_id) -> Decimal:
    """Sum budget totals in workspace base currency (locked + live FX fallback)."""
    from .budget_conversion import resolve_effective_budget_base

    total = Decimal("0")
    for budget in Budget.objects.filter(workspace_id=workspace_id).only(
        "total_budget",
        "currency",
        "total_budget_base",
        "base_currency_at_save",
        "rate_date",
        "created_at",
    ):
        effective = resolve_effective_budget_base(budget, workspace_id)
        if effective is not None:
            total += effective
    return total


def get_event_expense_summary(event_id, workspace_id):
    from apps.events.models import Event
    from apps.workspaces.models import Workspace

    event = Event.objects.filter(id=event_id, workspace_id=workspace_id).first()
    if not event:
        return None

    workspace = Workspace.objects.filter(id=workspace_id).first()

    expenses = Expense.objects.filter(workspace_id=workspace_id, event_id=event_id)

    budget = Budget.objects.filter(event=event).first()
    base_currency = get_workspace_base_currency(workspace_id)
    allocated_meta = _resolve_allocated_budget_rollup(event, budget, workspace_id)

    total_spend = sum_amount_base(
        expenses, ExpenseStatus.APPROVED, workspace_id=workspace_id
    )
    total_committed = sum_amount_base(
        expenses, ExpenseStatus.PENDING, workspace_id=workspace_id
    )

    by_category = _get_category_breakdown(
        expenses, str(workspace_id), ExpenseStatus.APPROVED
    )
    by_category = _add_percentages(by_category, float(total_spend))

    from .event_roi_revenue_service import get_event_revenue_from_hubspot_deals

    revenue = get_event_revenue_from_hubspot_deals(workspace_id, event_id)
    total_spend_float = float(total_spend)
    profit = revenue - total_spend_float
    has_profit = profit > 0
    roi_multiple = (
        round(revenue / total_spend_float, 2) if total_spend_float > 0 else None
    )

    currency_guard = build_currency_guard_metadata(
        expenses,
        base_currency,
        status_filter=ExpenseStatus.APPROVED,
        workspace_id=workspace_id,
    )
    committed_guard = build_unconverted_metadata(
        expenses, ExpenseStatus.PENDING, workspace_id=workspace_id
    )

    return {
        "event_id": str(event_id),
        "event_name": event.name,
        "total_spend": total_spend_float,
        "total_committed": float(total_committed),
        **allocated_meta,
        "currency": base_currency,
        "base_currency": base_currency,
        "by_category": by_category,
        "revenue": revenue,
        "profit": profit,
        "has_profit": has_profit,
        "roi_multiple": roi_multiple,
        "currency_breakdown": get_currency_breakdown(event, workspace),
        **currency_guard,
        "committed_unconverted_count": committed_guard["unconverted_count"],
    }


def get_workspace_expense_summary(workspace_id):
    from apps.events.models import Event
    from .event_roi_revenue_service import get_event_revenue_from_hubspot_deals

    base_currency = get_workspace_base_currency(workspace_id)
    expenses = Expense.objects.filter(workspace_id=workspace_id)

    total_budget = _sum_budget_base(workspace_id)

    total_spent = sum_amount_base(
        expenses, ExpenseStatus.APPROVED, workspace_id=workspace_id
    )
    total_committed = sum_amount_base(
        expenses, ExpenseStatus.PENDING, workspace_id=workspace_id
    )

    by_category = _get_category_breakdown(
        expenses, str(workspace_id), ExpenseStatus.APPROVED
    )
    by_category = _add_percentages(by_category, float(total_spent))

    event_ids = Event.objects.filter(workspace_id=workspace_id).values_list(
        "id", flat=True
    )
    total_revenue = sum(
        get_event_revenue_from_hubspot_deals(workspace_id, eid) for eid in event_ids
    )
    total_spent_float = float(total_spent)
    total_profit = total_revenue - total_spent_float
    has_profit = total_profit > 0

    currency_guard = build_currency_guard_metadata(
        expenses,
        base_currency,
        status_filter=ExpenseStatus.APPROVED,
        workspace_id=workspace_id,
    )

    return {
        "total_budget": float(total_budget),
        "total_spent": total_spent_float,
        "total_committed": float(total_committed),
        "remaining_budget": float(total_budget - total_spent),
        "base_currency": base_currency,
        "currency": base_currency,
        "by_category": by_category,
        "total_revenue": total_revenue,
        "total_profit": total_profit,
        "has_profit": has_profit,
        **currency_guard,
    }


def get_expenses_without_event_summary(workspace_id):
    base_currency = get_workspace_base_currency(workspace_id)
    expenses = Expense.objects.filter(
        workspace_id=workspace_id,
        event__isnull=True,
    )

    total_spend = sum_amount_base(
        expenses, ExpenseStatus.APPROVED, workspace_id=workspace_id
    )
    total_committed = sum_amount_base(
        expenses, ExpenseStatus.PENDING, workspace_id=workspace_id
    )

    by_category = _get_category_breakdown(
        expenses, str(workspace_id), ExpenseStatus.APPROVED
    )
    by_category = _add_percentages(by_category, float(total_spend))

    total_spend_float = float(total_spend)
    currency_guard = build_currency_guard_metadata(
        expenses,
        base_currency,
        status_filter=ExpenseStatus.APPROVED,
        workspace_id=workspace_id,
    )

    return {
        "event_id": None,
        "event_name": "General (No Event)",
        "total_spend": total_spend_float,
        "total_committed": float(total_committed),
        "allocated_budget": 0,
        "currency": base_currency,
        "base_currency": base_currency,
        "by_category": by_category,
        "revenue": 0.0,
        "profit": -total_spend_float,
        "has_profit": False,
        **currency_guard,
    }


def get_category_totals(workspace_id, event_id=None):
    base_currency = get_workspace_base_currency(workspace_id)
    expenses = Expense.objects.filter(workspace_id=workspace_id)
    if event_id and str(event_id).lower() not in ("none", "null", ""):
        expenses = expenses.filter(event_id=event_id)
    elif event_id and str(event_id).lower() in ("none", "null"):
        expenses = expenses.filter(event__isnull=True)

    by_category = _get_category_breakdown(
        expenses, str(workspace_id), ExpenseStatus.APPROVED
    )
    total = sum(r["amount"] for r in by_category)
    by_category = _add_percentages(by_category, total)

    return {
        "event_id": str(event_id) if event_id else None,
        "base_currency": base_currency,
        "categories": by_category,
        **build_currency_guard_metadata(
            expenses,
            base_currency,
            status_filter=ExpenseStatus.APPROVED,
            workspace_id=workspace_id,
        ),
    }
