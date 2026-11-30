"""
GET /api/v1/<workspace_id>/dashboard/reports/expenses/

Aggregated expense metrics for the module Reports tab.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Case, Count, F, Q, Sum, Value, When
from django.db.models.functions import Coalesce, TruncDate, TruncMonth
from django.http import QueryDict
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.dashboard.api.insights._shared import parse_date, require_membership
from common.permissions_service import require_permission
from apps.expenses.api.filters import ExpenseFilter
from apps.expenses.models import Budget
from apps.expenses.models.expense import ExpenseStatus
from apps.expenses.services.expense_list_queryset import workspace_expenses_queryset
from apps.workspaces.models import Workspace


def _expense_amount_expr():
    return Coalesce(F("amount_base"), F("amount"), Value(Decimal("0")))


def _filtered_expenses_queryset(workspace_id, params):
    today = date.today()
    start_raw = (params.get("start") or "").strip()
    end_raw = (params.get("end") or "").strip()
    start = parse_date(start_raw, today - timedelta(days=29))
    end = parse_date(end_raw, today)
    if start > end:
        start, end = end, start

    qd = QueryDict(mutable=True)
    qd["spent_after"] = start.isoformat()
    qd["spent_before"] = end.isoformat()

    status_filter = (params.get("status") or "").strip()
    if status_filter and status_filter.lower() != "all":
        qd["status"] = status_filter

    category_filter = (params.get("category") or "").strip()
    if category_filter and category_filter.lower() != "all":
        qd["category"] = category_filter

    qs = workspace_expenses_queryset(workspace_id)
    event_filter = (params.get("event") or "").strip()
    if event_filter and event_filter.lower() == "none":
        qs = qs.filter(event_id__isnull=True)
    elif event_filter and event_filter.lower() != "all":
        qs = qs.filter(event_id=event_filter)

    filterset = ExpenseFilter(qd, queryset=qs)
    return filterset.qs, start, end, event_filter or "all"


def _status_label(key: str) -> str:
    for value, label in ExpenseStatus.choices:
        if value == key:
            return label
    return key.replace("_", " ").title() if key else "Unknown"


def _breakdown_count_items(counter: Counter, label_fn, limit: int = 12) -> list[dict]:
    items = counter.most_common(limit)
    return [
        {"key": key, "label": label_fn(key), "count": count}
        for key, count in items
    ]


def get_expenses_report_data(workspace_id, params) -> dict:
    qs, start, end, event_filter = _filtered_expenses_queryset(workspace_id, params)

    workspace = Workspace.objects.filter(id=workspace_id).only("currency").first()
    currency = (workspace.currency if workspace else None) or "USD"

    amount_expr = _expense_amount_expr()
    agg = qs.aggregate(
        total_count=Count("id"),
        total_spend=Sum(amount_expr),
        approved_spend=Sum(
            Case(
                When(status=ExpenseStatus.APPROVED, then=amount_expr),
                default=Value(Decimal("0")),
            )
        ),
        pending_count=Count("id", filter=Q(status=ExpenseStatus.PENDING)),
    )
    total_count = agg["total_count"] or 0
    total_spend = agg["total_spend"] or Decimal("0")
    approved_spend = agg["approved_spend"] or Decimal("0")
    pending_count = agg["pending_count"] or 0

    category_rows = (
        qs.values("category_id", "category__name")
        .annotate(amount=Sum(amount_expr))
        .order_by("-amount")[:12]
    )
    category_breakdown = [
        {
            "key": str(row["category_id"]) if row["category_id"] else "uncategorized",
            "label": row["category__name"] or "Uncategorized",
            "count": float(row["amount"] or 0),
        }
        for row in category_rows
    ]

    status_counter = Counter(
        {
            (row["status"] or "unknown").lower(): row["count"]
            for row in qs.values("status").annotate(count=Count("id"))
        }
    )
    status_breakdown = _breakdown_count_items(status_counter, _status_label)

    month_rows = (
        qs.annotate(period=Coalesce("spent_from", TruncDate("created_at")))
        .filter(period__isnull=False)
        .annotate(month=TruncMonth("period"))
        .values("month")
        .annotate(amount=Sum(amount_expr))
        .order_by("month")
    )
    series = [
        {"label": row["month"].strftime("%b %Y"), "count": float(row["amount"] or 0)}
        for row in month_rows
    ][-12:]

    budgets_qs = Budget.objects.filter(workspace_id=workspace_id).select_related("event")
    if event_filter and event_filter.lower() not in ("all", "none"):
        budgets_qs = budgets_qs.filter(event_id=event_filter)
    elif event_filter.lower() == "none":
        budgets_qs = budgets_qs.filter(event_id__isnull=True)

    budget_vs_actual = []
    for budget in budgets_qs.order_by("-total_budget")[:12]:
        label = budget.title or (
            budget.event.name if budget.event_id and budget.event else "General"
        )
        budget_vs_actual.append(
            {
                "key": str(budget.event_id) if budget.event_id else "none",
                "label": (label or "Budget")[:32],
                "budget": float(budget.total_budget or 0),
                "spent": float(budget.total_spent or 0),
            }
        )

    return {
        "kpis": {
            "total_count": total_count,
            "total_spend": float(total_spend),
            "approved_spend": float(approved_spend),
            "pending_count": pending_count,
        },
        "breakdowns": {
            "by_category": category_breakdown,
            "by_status": status_breakdown,
        },
        "series": series,
        "budget_vs_actual": budget_vs_actual,
        "meta": {
            "start": start.isoformat(),
            "end": end.isoformat(),
            "currency": currency,
            "status": (params.get("status") or "all"),
            "category": (params.get("category") or "all"),
            "event": event_filter or "all",
        },
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def expenses_report_view(request, workspace_id):
    err = require_membership(request, workspace_id)
    if err:
        return err

    require_permission(request.user, workspace_id, 'expense', 'read')

    return Response(
        get_expenses_report_data(workspace_id, request.query_params),
        status=status.HTTP_200_OK,
    )
