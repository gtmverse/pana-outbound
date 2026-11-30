"""
GET /api/v1/<workspace_id>/dashboard/reports/demo-bookings/

Aggregated demo booking metrics for the module Reports tab.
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

from apps.leads.models import DemoBooking
from apps.leads.services.lead_list_queryset import (
    CRM_IMPORTED_DEMO_SOURCES,
    exclude_crm_imported_demos,
    only_crm_imported_demos,
)
from apps.dashboard.api.insights._shared import parse_date as insights_parse_date, require_membership
from common.permissions_service import require_permission

MODE_LABELS = {
    "virtual": "Virtual",
    "google_meet": "Google Meet",
    "calendly": "Calendly",
    "in_person": "In-Person",
    "hubspot": "HubSpot",
}


def _humanize(key: str) -> str:
    if not key:
        return "Unknown"
    return str(key).replace("_", " ").strip().title()


def _breakdown_items(counter: Counter, limit: int = 12) -> list[dict]:
    items = counter.most_common(limit)
    return [
        {"key": key, "label": _humanize(key), "count": count}
        for key, count in items
    ]


def _mode_breakdown(counter: Counter) -> list[dict]:
    items = counter.most_common(12)
    return [
        {
            "key": key,
            "label": MODE_LABELS.get(key, _humanize(key)),
            "count": count,
        }
        for key, count in items
    ]


def _filtered_bookings_queryset(workspace_id, params):
    today = date.today()
    start_raw = (params.get("start") or "").strip()
    end_raw = (params.get("end") or "").strip()
    start = insights_parse_date(start_raw, today - timedelta(days=29))
    end = insights_parse_date(end_raw, today)
    if start > end:
        start, end = end, start

    qs = DemoBooking.objects.filter(workspace_id=workspace_id).select_related(
        "rep", "workspace_event"
    )
    qs = qs.filter(start_time__date__gte=start, start_time__date__lte=end)

    status_filter = (params.get("status") or "").strip()
    if status_filter and status_filter.lower() != "all":
        qs = qs.filter(status=status_filter)

    source_filter = (params.get("source") or "").strip()
    if source_filter and source_filter.lower() != "all":
        qs = qs.filter(source=source_filter)

    mode_filter = (params.get("mode") or "").strip()
    if mode_filter and mode_filter.lower() != "all":
        qs = qs.filter(mode=mode_filter)

    sales_rep = (params.get("sales_rep") or "").strip()
    if sales_rep and sales_rep.lower() != "all":
        qs = qs.filter(rep__email__iexact=sales_rep)

    event_id = (params.get("workspace_event_id") or "").strip()
    if event_id and event_id.lower() != "all":
        qs = qs.filter(workspace_event_id=event_id)

    return qs, start, end


def get_demo_bookings_report_data(workspace_id, params) -> dict:
    qs_all, start, end = _filtered_bookings_queryset(workspace_id, params)
    source_filter = (params.get("source") or "all").strip().lower()
    if source_filter and source_filter != "all":
        qs = qs_all
        crm_qs = (
            only_crm_imported_demos(qs_all)
            if source_filter in CRM_IMPORTED_DEMO_SOURCES
            else only_crm_imported_demos(qs_all).none()
        )
    else:
        qs = exclude_crm_imported_demos(qs_all)
        crm_qs = only_crm_imported_demos(qs_all)

    total = qs.count()
    completed = qs.filter(status__iexact="completed").count()
    no_show = qs.filter(status__iexact="no-show").count()
    converted = qs.filter(lead_id__isnull=False).count()
    no_show_rate = round((no_show / total) * 100) if total else 0
    conversion_rate = round((converted / total) * 100) if total else 0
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
    mode_counter = Counter(
        {
            row["mode"] or "unknown": row["count"]
            for row in qs.values("mode").annotate(count=Count("id"))
        }
    )
    crm_source_counter = Counter(
        {
            row["source"] or "unknown": row["count"]
            for row in crm_qs.values("source").annotate(count=Count("id"))
        }
    )

    month_rows = (
        qs.filter(start_time__isnull=False)
        .annotate(month=TruncMonth("start_time"))
        .values("month")
        .annotate(count=Count("id"))
        .order_by("month")
    )
    series = [
        {"label": row["month"].strftime("%b %Y"), "count": row["count"]}
        for row in month_rows
    ][-12:]

    crm_month_rows = (
        crm_qs.filter(start_time__isnull=False)
        .annotate(month=TruncMonth("start_time"))
        .values("month")
        .annotate(count=Count("id"))
        .order_by("month")
    )
    crm_series = [
        {"label": row["month"].strftime("%b %Y"), "count": row["count"]}
        for row in crm_month_rows
    ][-12:]

    return {
        "kpis": {
            "total": total,
            "completed": completed,
            "converted": converted,
            "conversion_rate_percent": conversion_rate,
            "no_show_count": no_show,
            "no_show_rate_percent": no_show_rate,
            "crm_imported": crm_total,
        },
        "breakdowns": {
            "by_status": _breakdown_items(status_counter),
            "by_source": _breakdown_items(source_counter),
            "by_mode": _mode_breakdown(mode_counter),
            "crm_by_source": _breakdown_items(crm_source_counter),
        },
        "series": series[-12:],
        "crm_series": crm_series,
        "meta": {
            "start": start.isoformat(),
            "end": end.isoformat(),
            "workspace_event_id": (params.get("workspace_event_id") or "all"),
            "status": (params.get("status") or "all"),
            "source": (params.get("source") or "all"),
            "mode": (params.get("mode") or "all"),
            "sales_rep": (params.get("sales_rep") or "all"),
        },
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def demo_bookings_report_view(request, workspace_id):
    err = require_membership(request, workspace_id)
    if err:
        return err

    require_permission(request.user, workspace_id, 'demo', 'read')

    return Response(
        get_demo_bookings_report_data(workspace_id, request.query_params),
        status=status.HTTP_200_OK,
    )
