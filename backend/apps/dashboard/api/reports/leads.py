"""
GET /api/v1/<workspace_id>/dashboard/reports/leads/

Aggregated lead metrics for the module Reports tab.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta

from django.db.models import Count
from django.db.models.functions import TruncMonth
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.dashboard.api.insights._shared import (
    parse_date,
    range_window,
    require_membership,
)
from apps.dashboard.api.insights.breakdowns import SOURCE_LABELS, STATUS_LABELS
from apps.leads.services.lead_audience_stats import (
    compute_all_events_audience_stats,
    compute_lead_audience_stats,
)
from apps.leads.services.lead_list_queryset import (
    CRM_IMPORTED_LEAD_SOURCES,
    exclude_crm_imported_leads,
    only_crm_imported_leads,
    workspace_leads_queryset,
)
from common.permissions_service import require_permission


def _humanize(key: str) -> str:
    if not key:
        return "Unknown"
    return str(key).replace("_", " ").strip().title()


def _labeled_breakdown(
    counter: Counter,
    labels: dict[str, str],
    *,
    limit: int = 12,
) -> list[dict]:
    items = counter.most_common(limit)
    return [
        {
            "key": key,
            "label": labels.get(key, _humanize(key)),
            "count": count,
        }
        for key, count in items
    ]


def _filtered_leads_queryset(workspace_id, params):
    today = date.today()
    start_raw = (params.get("start") or "").strip()
    end_raw = (params.get("end") or "").strip()
    start = parse_date(start_raw, today - timedelta(days=29))
    end = parse_date(end_raw, today)
    if start > end:
        start, end = end, start

    start_dt, end_dt = range_window(start, end)
    qs = workspace_leads_queryset(workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )

    status_filter = (params.get("status") or "").strip()
    if status_filter and status_filter.lower() != "all":
        qs = qs.filter(status=status_filter)

    source_filter = (params.get("source") or "").strip()
    if source_filter and source_filter.lower() != "all":
        qs = qs.filter(source=source_filter)

    event_id = (params.get("event_id") or "").strip()
    if event_id and event_id.lower() != "all":
        from apps.leads.services.lead_event_scope import leads_associated_with_event_q

        qs = qs.filter(leads_associated_with_event_q(workspace_id, event_id))

    team_id = (params.get("team_id") or "").strip()
    if team_id and team_id.lower() != "all":
        qs = qs.filter(team_id=team_id)

    return qs, start, end


def get_leads_report_data(workspace_id, params) -> dict:
    qs_all, start, end = _filtered_leads_queryset(workspace_id, params)
    source_filter = (params.get("source") or "all").strip().lower()
    # When the user explicitly filters to a CRM source, show that slice in KPIs.
    # Otherwise headline totals are capture-only; CRM is a separate block.
    if source_filter and source_filter != "all":
        qs = qs_all
        crm_qs = (
            only_crm_imported_leads(qs_all)
            if source_filter in CRM_IMPORTED_LEAD_SOURCES
            else only_crm_imported_leads(qs_all).none()
        )
    else:
        qs = exclude_crm_imported_leads(qs_all)
        crm_qs = only_crm_imported_leads(qs_all)

    total = qs.count()
    qualified = qs.filter(status__iexact="qualified").count()
    won = qs.filter(status__iexact="won").count()
    win_rate = round((won / total) * 100) if total else 0
    crm_total = crm_qs.count()

    status_counter = Counter(
        {
            (row["status"] or "unknown").lower(): row["count"]
            for row in qs.values("status").annotate(count=Count("id"))
        }
    )
    source_counter = Counter(
        {
            row["source"] or "unknown": row["count"]
            for row in qs.values("source").annotate(count=Count("id"))
        }
    )
    crm_source_counter = Counter(
        {
            row["source"] or "unknown": row["count"]
            for row in crm_qs.values("source").annotate(count=Count("id"))
        }
    )

    month_rows = (
        qs.filter(captured_at__isnull=False)
        .annotate(month=TruncMonth("captured_at"))
        .values("month")
        .annotate(count=Count("id"))
        .order_by("month")
    )
    series = [
        {"label": row["month"].strftime("%b %Y"), "count": row["count"]}
        for row in month_rows
    ]

    crm_month_rows = (
        crm_qs.filter(captured_at__isnull=False)
        .annotate(month=TruncMonth("captured_at"))
        .values("month")
        .annotate(count=Count("id"))
        .order_by("month")
    )
    crm_series = [
        {"label": row["month"].strftime("%b %Y"), "count": row["count"]}
        for row in crm_month_rows
    ]

    # Audience breakdown:
    # - specific event_id: per-event new/returning stats.
    # - missing or "all" event_id: aggregate across leads in the date window.
    event_id = (params.get("event_id") or "all").strip()
    audience_stats = None
    by_audience: list[dict] = []

    if event_id.lower() != "all":
        audience_stats = compute_lead_audience_stats(workspace_id, event_id)
    else:
        start_dt, end_dt = range_window(start, end)
        audience_stats = compute_all_events_audience_stats(
            workspace_id,
            start_dt,
            end_dt,
        )

    if audience_stats is not None:
        by_audience = [
            {
                "key": "new",
                "label": "New attendees",
                "count": audience_stats.get("new_attendees", 0),
            },
            {
                "key": "returning",
                "label": "Returning attendees",
                "count": audience_stats.get("returning_attendees", 0),
            },
        ]

    kpis = {
        "total": total,
        "qualified": qualified,
        "won": won,
        "win_rate_percent": win_rate,
        "crm_imported": crm_total,
    }
    if audience_stats:
        kpis.update(
            {
                "total_attendees": audience_stats["total_attendees"],
                "new_attendees": audience_stats["new_attendees"],
                "returning_attendees": audience_stats["returning_attendees"],
                "new_pct": audience_stats["new_pct"],
                "returning_pct": audience_stats["returning_pct"],
            }
        )

    return {
        "kpis": kpis,
        "breakdowns": {
            "by_status": _labeled_breakdown(status_counter, STATUS_LABELS),
            "by_source": _labeled_breakdown(source_counter, SOURCE_LABELS),
            "by_audience": by_audience,
            "crm_by_source": _labeled_breakdown(crm_source_counter, SOURCE_LABELS),
        },
        "series": series[-12:],
        "crm_series": crm_series[-12:],
        "meta": {
            "start": start.isoformat(),
            "end": end.isoformat(),
            "status": (params.get("status") or "all"),
            "source": (params.get("source") or "all"),
            "event_id": (params.get("event_id") or "all"),
            "team_id": (params.get("team_id") or "all"),
        },
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def leads_report_view(request, workspace_id):
    err = require_membership(request, workspace_id)
    if err:
        return err

    require_permission(request.user, workspace_id, 'lead', 'read')

    return Response(
        get_leads_report_data(workspace_id, request.query_params),
        status=status.HTTP_200_OK,
    )
