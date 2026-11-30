"""
GET /api/v1/<workspace_id>/dashboard/reports/budgets/

Aggregated budget metrics for the module Reports tab.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal

from django.http import QueryDict
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.dashboard.api.insights._shared import (
    parse_date,
    range_window,
    require_membership,
)
from apps.expenses.api.filters import BudgetFilter
from apps.expenses.models import Budget
from apps.workspaces.models import Workspace
from common.permissions_service import require_permission


HEALTH_LABELS = {
    "on_track": "On track",
    "at_risk": "At risk",
    "over_budget": "Over budget",
    "no_budget": "No budget set",
}


def _budget_health(budget: Budget) -> str:
    total = budget.effective_budget_base or Decimal("0")
    if total <= 0:
        return "no_budget"
    spent = budget.total_spent or Decimal("0")
    utilization = float(spent / total * 100)
    if utilization >= 100:
        return "over_budget"
    if utilization >= 80:
        return "at_risk"
    return "on_track"


def _budget_label(budget: Budget) -> str:
    if budget.title:
        return budget.title
    if budget.event_id and budget.event:
        return budget.event.name or "Event"
    return "Budget"


def _filtered_budgets_queryset(workspace_id, params):
    today = date.today()
    start_raw = (params.get("start") or "").strip()
    end_raw = (params.get("end") or "").strip()
    start = parse_date(start_raw, today - timedelta(days=29))
    end = parse_date(end_raw, today)
    if start > end:
        start, end = end, start

    start_dt, end_dt = range_window(start, end)
    qs = Budget.objects.filter(workspace_id=workspace_id).select_related("event")
    qs = qs.filter(created_at__gte=start_dt, created_at__lt=end_dt)

    qd = QueryDict(mutable=True)
    event_filter = (params.get("event") or "").strip()
    if event_filter and event_filter.lower() != "all":
        qd["event"] = event_filter

    health_filter = (params.get("health") or "").strip()
    if health_filter and health_filter.lower() != "all":
        qd["health"] = health_filter

    filterset = BudgetFilter(qd, queryset=qs)
    return filterset.qs, start, end


def _breakdown_count_items(counter: Counter, limit: int = 12) -> list[dict]:
    items = counter.most_common(limit)
    return [
        {
            "key": key,
            "label": HEALTH_LABELS.get(key, key.replace("_", " ").title()),
            "count": count,
        }
        for key, count in items
    ]


def get_budgets_report_data(workspace_id, params) -> dict:
    qs, start, end = _filtered_budgets_queryset(workspace_id, params)

    workspace = Workspace.objects.filter(id=workspace_id).only("currency").first()
    currency = (workspace.currency if workspace else None) or "USD"

    budget_count = qs.count()
    total_budget = Decimal("0")
    total_spent = Decimal("0")
    total_committed = Decimal("0")

    health_counter: Counter = Counter()
    month_counter: Counter = Counter()
    event_rows: dict[str, dict] = {}

    for budget in qs:
        allocated = budget.effective_budget_base or Decimal("0")
        spent = budget.total_spent or Decimal("0")
        committed = budget.total_committed or Decimal("0")

        total_budget += allocated
        total_spent += spent
        total_committed += committed

        health_key = _budget_health(budget)
        health_counter[health_key] += 1

        if budget.created_at:
            month_counter[budget.created_at.strftime("%b %Y")] += 1

        event_key = str(budget.event_id) if budget.event_id else "unknown"
        label = _budget_label(budget)[:32]
        row = event_rows.setdefault(
            event_key,
            {
                "key": event_key,
                "label": label,
                "budget": Decimal("0"),
                "spent": Decimal("0"),
            },
        )
        row["budget"] += allocated
        row["spent"] += spent

    remaining = total_budget - total_spent
    utilization_percent = (
        round(float(total_spent / total_budget * 100)) if total_budget > 0 else 0
    )

    by_event = sorted(
        event_rows.values(),
        key=lambda r: float(r["spent"]),
        reverse=True,
    )[:12]
    budget_vs_actual = [
        {
            "key": row["key"],
            "label": row["label"],
            "budget": float(row["budget"]),
            "spent": float(row["spent"]),
        }
        for row in by_event
    ]

    series = [
        {"label": label, "count": count}
        for label, count in sorted(month_counter.items(), key=lambda x: x[0])
    ][-12:]

    return {
        "kpis": {
            "budget_count": budget_count,
            "total_budget": float(total_budget),
            "total_spent": float(total_spent),
            "total_remaining": float(remaining),
            "total_committed": float(total_committed),
            "utilization_percent": utilization_percent,
        },
        "breakdowns": {
            "by_health": _breakdown_count_items(health_counter),
        },
        "series": series,
        "budget_vs_actual": budget_vs_actual,
        "meta": {
            "start": start.isoformat(),
            "end": end.isoformat(),
            "currency": currency,
            "event": (params.get("event") or "all"),
            "health": (params.get("health") or "all"),
        },
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def budgets_report_view(request, workspace_id):
    err = require_membership(request, workspace_id)
    if err:
        return err

    require_permission(request.user, workspace_id, 'budget', 'read')

    return Response(
        get_budgets_report_data(workspace_id, request.query_params),
        status=status.HTTP_200_OK,
    )
