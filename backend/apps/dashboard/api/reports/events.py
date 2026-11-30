"""
GET /api/v1/<workspace_id>/dashboard/reports/events/

Aggregated event catalog metrics for the module Reports tab.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Count, Q
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.dashboard.api.insights._shared import (
    parse_date,
    require_membership,
)
from apps.events.models.event import Event
from apps.events.models.objective import EventObjective
from apps.events.services.company_participation import (
    MODE_LABELS,
    PARTICIPATION_MODE_KEYS,
    active_participation_modes,
    is_sponsored_from_custom_fields,
)
from apps.workspaces.models import Workspace
from apps.leads.services.lead_list_queryset import capture_leads_q
from common.permissions_service import require_permission


STATUS_LABELS = {
    "active": "Active",
    "completed": "Completed",
}


def _humanize(key: str) -> str:
    if not key:
        return "Unknown"
    return str(key).replace("_", " ").strip().title()


def _filtered_events_queryset(workspace_id, params):
    today = date.today()
    start_raw = (params.get("start") or "").strip()
    end_raw = (params.get("end") or "").strip()
    start = parse_date(start_raw, today - timedelta(days=29))
    end = parse_date(end_raw, today)
    if start > end:
        start, end = end, start

    qs = (
        Event.objects.filter(workspace_id=workspace_id)
        .select_related("category", "event_type", "team")
        .annotate(
            lead_count=Count(
                "leads",
                distinct=True,
                filter=capture_leads_q(relation="leads"),
            ),
            demo_count=Count("demo_bookings", distinct=True),
        )
    )

    # Match the events list: status/objective/type/team filters apply to the catalog.
    # The selected date range is used for the time-series chart, not to hide events
    # whose start dates fall outside the window (e.g. upcoming or TBA events).

    segment = (params.get("segment") or "").strip()
    if segment == "completed":
        qs = qs.filter(status=Event.EventStatus.COMPLETED)
    elif segment == "active":
        qs = qs.filter(status=Event.EventStatus.ACTIVE)
    else:
        status_filter = (params.get("status") or "").strip()
        if status_filter and status_filter.lower() not in ("all", ""):
            qs = qs.filter(status=status_filter)

    category = (params.get("category") or "").strip()
    if category and category.lower() != "all":
        qs = qs.filter(category_id=category)

    objective = (params.get("objective") or "").strip()
    if objective and objective.lower() != "all":
        qs = qs.filter(event_goals__has_key=objective)

    event_type = (params.get("event_type") or "").strip()
    if event_type and event_type.lower() != "all":
        qs = qs.filter(event_type_id=event_type)

    team_id = (params.get("team_id") or "").strip()
    if team_id and team_id.lower() != "all":
        qs = qs.filter(team_id=team_id)

    return qs, start, end


def _breakdown_count_items(
    counter: Counter,
    label_fn,
    *,
    limit: int = 12,
) -> list[dict]:
    items = counter.most_common(limit)
    return [
        {"key": key, "label": label_fn(key), "count": count}
        for key, count in items
    ]


def get_events_report_data(workspace_id, params) -> dict:
    qs, start, end = _filtered_events_queryset(workspace_id, params)

    workspace = Workspace.objects.filter(id=workspace_id).only("currency").first()
    currency = (workspace.currency if workspace else None) or "USD"

    total_events = qs.count()
    active_count = qs.filter(status=Event.EventStatus.ACTIVE).count()
    completed_count = qs.filter(status=Event.EventStatus.COMPLETED).count()

    total_budget = Decimal("0")
    total_leads = 0
    total_demos = 0

    status_counter: Counter = Counter()
    category_counter: Counter = Counter()
    category_labels: dict[str, str] = {}
    objective_counter: Counter = Counter()
    type_counter: Counter = Counter()
    type_labels: dict[str, str] = {}
    participation_counter: Counter = Counter()
    month_counter: Counter = Counter()

    for event in qs:
        total_budget += event.allocated_budget or Decimal("0")
        total_leads += getattr(event, "lead_count", 0) or 0
        total_demos += getattr(event, "demo_count", 0) or 0

        status_key = (event.status or "unknown").lower()
        status_counter[status_key] += 1

        cat_id = str(event.category_id) if event.category_id else "uncategorized"
        cat_label = event.category.name if event.category_id else "Uncategorized"
        category_labels[cat_id] = cat_label
        category_counter[cat_id] += 1

        goals = event.event_goals if isinstance(event.event_goals, dict) else {}
        for objective_key in goals.keys():
            if isinstance(goals.get(objective_key), list):
                objective_counter[objective_key] += 1

        type_id = str(event.event_type_id) if event.event_type_id else "unset"
        type_label = event.event_type.name if event.event_type_id else "No type"
        type_labels[type_id] = type_label
        type_counter[type_id] += 1

        if is_sponsored_from_custom_fields(event.custom_fields_data):
            modes = active_participation_modes(event.company_participation)
            if modes:
                for mode in modes:
                    participation_counter[mode] += 1
            else:
                participation_counter["unset"] += 1

        period = event.start_date or (
            event.created_at.date() if event.created_at else None
        )
        if period and start <= period <= end:
            month_counter[period.strftime("%b %Y")] += 1

    def status_label(key: str) -> str:
        return STATUS_LABELS.get(key, _humanize(key))

    def category_label(key: str) -> str:
        return category_labels.get(key, _humanize(key))

    objective_name_by_key: dict[str, str] = {}
    if objective_counter:
        from uuid import UUID

        keys = list(objective_counter.keys())
        slug_keys: list[str] = []
        uuid_keys: list[str] = []
        for key in keys:
            try:
                UUID(key)
                uuid_keys.append(key)
            except (ValueError, TypeError, AttributeError):
                slug_keys.append(key)

        objective_q = Q()
        if slug_keys:
            objective_q |= Q(slug__in=slug_keys)
        if uuid_keys:
            objective_q |= Q(id__in=uuid_keys)

        if objective_q:
            for obj in EventObjective.objects.filter(objective_q).only(
                "id", "slug", "name"
            ):
                objective_name_by_key[obj.goal_key] = obj.name

    def objective_label(key: str) -> str:
        return objective_name_by_key.get(key, _humanize(key))

    def type_label(key: str) -> str:
        return type_labels.get(key, _humanize(key))

    def participation_label(key: str) -> str:
        if key == "unset":
            return "Not set"
        return MODE_LABELS.get(key, _humanize(key))

    series = [
        {"label": label, "count": count}
        for label, count in sorted(month_counter.items(), key=lambda x: x[0])
    ][-12:]

    return {
        "kpis": {
            "total_events": total_events,
            "active_count": active_count,
            "completed_count": completed_count,
            "total_allocated_budget": float(total_budget),
            "total_leads": total_leads,
            "total_demo_bookings": total_demos,
        },
        "breakdowns": {
            "by_status": _breakdown_count_items(status_counter, status_label),
            "by_category": _breakdown_count_items(
                category_counter, category_label
            ),
            "by_objective": _breakdown_count_items(
                objective_counter, objective_label
            ),
            "by_event_type": _breakdown_count_items(type_counter, type_label),
            "by_company_participation": _breakdown_count_items(
                participation_counter,
                participation_label,
            ),
        },
        "series": series,
        "meta": {
            "start": start.isoformat(),
            "end": end.isoformat(),
            "currency": currency,
            "segment": (params.get("segment") or "all"),
            "category": (params.get("category") or "all"),
            "objective": (params.get("objective") or "all"),
            "event_type": (params.get("event_type") or "all"),
            "team_id": (params.get("team_id") or "all"),
        },
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def events_report_view(request, workspace_id):
    err = require_membership(request, workspace_id)
    if err:
        return err

    require_permission(request.user, workspace_id, 'event', 'read')

    return Response(
        get_events_report_data(workspace_id, request.query_params),
        status=status.HTTP_200_OK,
    )
