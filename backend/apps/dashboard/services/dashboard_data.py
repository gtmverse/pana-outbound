"""
Shared dashboard aggregation helpers used by KPI, charts, and bootstrap endpoints.
"""

from collections import defaultdict
from datetime import date, datetime, timedelta

from django.db.models import Count, Q

from apps.leads.models import DemoBooking
from apps.leads.services.lead_list_queryset import (
    exclude_crm_imported_demos,
    exclude_crm_imported_leads,
    only_crm_imported_demos,
    only_crm_imported_leads,
    workspace_leads_queryset,
)

_LEAD_SOURCE_LABELS = {
    "manual": "Manual Entry",
    "apollo": "Apollo",
    "autopilot": "Autopilot Campaign",
    "crm": "CRM Sync",
    "hubspot": "HubSpot",
    "pipedrive": "Pipedrive",
    "salesforce": "Salesforce",
    "attio": "Attio",
    "demo_booking": "Demo Booking",
    "csv": "CSV Import",
}

_LEAD_STATUS_LABELS = {
    "qualified": "Qualified",
    "new": "New",
    "contacted": "Contacted",
    "won": "Won",
    "lost": "Lost",
    "disqualified": "Disqualified",
    "nurturing": "Nurturing",
}


def parse_dashboard_dates(start_raw, end_raw, *, default_days=29):
    today = date.today()
    start = _parse_date(start_raw, today - timedelta(days=default_days))
    end = _parse_date(end_raw, today)
    if start > end:
        start, end = end, start
    return start, end


def build_kpis_payload(workspace_id, start, end):
    prev_start, prev_end = _previous_period(start, end)
    start_dt, end_dt = _range_window(start, end)
    prev_start_dt, prev_end_dt = _range_window(prev_start, prev_end)

    leads_all = workspace_leads_queryset(workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )
    prev_leads_all = workspace_leads_queryset(workspace_id).filter(
        captured_at__gte=prev_start_dt,
        captured_at__lt=prev_end_dt,
    )

    leads_qs = exclude_crm_imported_leads(leads_all)
    prev_leads_qs = exclude_crm_imported_leads(prev_leads_all)
    crm_leads_qs = only_crm_imported_leads(leads_all)
    prev_crm_leads_qs = only_crm_imported_leads(prev_leads_all)

    lead_agg = leads_qs.aggregate(
        leads_count=Count("id"),
        qualified_count=Count("id", filter=Q(status__iexact="qualified")),
        won_count=Count("id", filter=Q(status__iexact="won")),
        demo_leads_count=Count("id", filter=Q(source="demo_booking")),
    )
    leads_count = lead_agg["leads_count"] or 0
    prev_leads_count = prev_leads_qs.count()
    crm_leads_count = crm_leads_qs.count()
    prev_crm_leads_count = prev_crm_leads_qs.count()
    won_count = lead_agg["won_count"] or 0
    win_rate_percent = round((won_count / leads_count) * 100) if leads_count else 0

    demos_all = _demos_in_period(workspace_id, start_dt, end_dt)
    prev_demos_all = _demos_in_period(workspace_id, prev_start_dt, prev_end_dt)
    demo_count = exclude_crm_imported_demos(demos_all).count()
    prev_demo_count = exclude_crm_imported_demos(prev_demos_all).count()
    crm_demo_count = only_crm_imported_demos(demos_all).count()
    prev_crm_demo_count = only_crm_imported_demos(prev_demos_all).count()

    # All-time people stock (WorkspaceContact). Independent of date / CRM filters.
    from apps.leads.models.workspace_contact import WorkspaceContact

    total_contacts = WorkspaceContact.objects.filter(
        workspace_id=workspace_id
    ).count()

    return {
        "period": {"start": str(start), "end": str(end)},
        "prev_period": {"start": str(prev_start), "end": str(prev_end)},
        "total_contacts": total_contacts,
        "leads_captured": leads_count,
        "leads_growth": _pct_change(leads_count, prev_leads_count),
        "qualified": lead_agg["qualified_count"] or 0,
        "won": won_count,
        "win_rate_percent": win_rate_percent,
        "demo_bookings": demo_count,
        "demo_growth": _pct_change(demo_count, prev_demo_count),
        "demo_leads_captured": lead_agg["demo_leads_count"] or 0,
        "crm_leads_imported": crm_leads_count,
        "crm_leads_growth": _pct_change(crm_leads_count, prev_crm_leads_count),
        "crm_demo_bookings": crm_demo_count,
        "crm_demo_growth": _pct_change(crm_demo_count, prev_crm_demo_count),
    }


def build_charts_payload(workspace_id, start, end):
    total_days = (end - start).days + 1
    start_dt, end_dt = _range_window(start, end)

    leads_all = workspace_leads_queryset(workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )
    leads_qs = exclude_crm_imported_leads(leads_all)
    crm_leads_qs = only_crm_imported_leads(leads_all)

    leads_by_day = defaultdict(int)
    for row in (
        leads_qs.exclude(source="demo_booking")
        .values("captured_at__date")
        .annotate(n=Count("id"))
    ):
        leads_by_day[_ymd(row["captured_at__date"])] = row["n"]

    crm_leads_by_day = defaultdict(int)
    for row in crm_leads_qs.values("captured_at__date").annotate(n=Count("id")):
        crm_leads_by_day[_ymd(row["captured_at__date"])] = row["n"]

    demos_all = _demos_in_period(workspace_id, start_dt, end_dt)
    demos_by_day = defaultdict(int)
    _accumulate_demo_days(
        exclude_crm_imported_demos(demos_all), start, end, start_dt, end_dt, demos_by_day
    )
    crm_demos_by_day = defaultdict(int)
    _accumulate_demo_days(
        only_crm_imported_demos(demos_all), start, end, start_dt, end_dt, crm_demos_by_day
    )

    days = list(_each_day(start, end))
    chart_labels = [_label_for_day(d, total_days) for d in days]
    daily_leads = [leads_by_day.get(_ymd(d), 0) for d in days]
    daily_demos = [demos_by_day.get(_ymd(d), 0) for d in days]
    daily_crm_leads = [crm_leads_by_day.get(_ymd(d), 0) for d in days]
    daily_crm_demos = [crm_demos_by_day.get(_ymd(d), 0) for d in days]
    crm_by_source = [
        {
            "key": row["source"] or "unknown",
            "label": (row["source"] or "unknown").replace("_", " ").title(),
            "count": row["n"],
        }
        for row in crm_leads_qs.values("source")
        .annotate(n=Count("id"))
        .order_by("-n")
    ]

    return {
        "period": {"start": str(start), "end": str(end)},
        "engagement": {
            "range_start": str(start),
            "range_end": str(end),
            "chart_labels": chart_labels,
            "daily_leads": daily_leads,
            "daily_demos": daily_demos,
        },
        "crm_imports": {
            "range_start": str(start),
            "range_end": str(end),
            "chart_labels": chart_labels,
            "daily_crm_leads": daily_crm_leads,
            "daily_crm_demos": daily_crm_demos,
            "by_source": crm_by_source,
            "total_leads": sum(daily_crm_leads),
            "total_demos": sum(daily_crm_demos),
        },
    }


def build_secondary_payload(workspace_id, start, end):
    """Slim fields for dashboard cards: lead breakdowns and demo rates."""
    start_dt, end_dt = _range_window(start, end)

    leads_qs = exclude_crm_imported_leads(
        workspace_leads_queryset(workspace_id).filter(
            captured_at__gte=start_dt,
            captured_at__lt=end_dt,
        )
    )
    lead_status = _bucketize(
        leads_qs.values("status").annotate(c=Count("id")).values("status", "c"),
        key_field="status",
        labels=_LEAD_STATUS_LABELS,
    )
    lead_source = _bucketize(
        leads_qs.values("source").annotate(c=Count("id")).values("source", "c"),
        key_field="source",
        labels=_LEAD_SOURCE_LABELS,
    )

    demos_qs = exclude_crm_imported_demos(_demos_in_period(workspace_id, start_dt, end_dt))
    demo_agg = demos_qs.aggregate(
        total=Count("id"),
        no_show=Count("id", filter=Q(status__iexact="no-show")),
        converted=Count("id", filter=Q(lead_id__isnull=False)),
    )
    demo_total = demo_agg["total"] or 0
    no_show = demo_agg["no_show"] or 0
    converted = demo_agg["converted"] or 0

    return {
        "breakdowns": {
            "lead_status": lead_status,
            "lead_source": lead_source,
        },
        "demos": {
            "kpis": {
                "conversion_rate_percent": round((converted / demo_total) * 100) if demo_total else 0,
                "no_show_rate_percent": round((no_show / demo_total) * 100) if demo_total else 0,
            }
        },
    }


def build_bootstrap_payload(workspace_id, start, end):
    return {
        "kpis": build_kpis_payload(workspace_id, start, end),
        "charts": build_charts_payload(workspace_id, start, end),
        "secondary": build_secondary_payload(workspace_id, start, end),
    }


def _demos_in_period_q(start_dt, end_dt):
    """Demos scheduled in the window, or created in the window.

    Future-dated bookings still count when they were booked recently.
    Same rule as frontend dashboardAggregates.bookingInDemoWindow.
    """
    return Q(start_time__gte=start_dt, start_time__lt=end_dt) | Q(
        created_at__gte=start_dt, created_at__lt=end_dt
    )


def _demos_in_period(workspace_id, start_dt, end_dt):
    return DemoBooking.objects.filter(workspace_id=workspace_id).filter(
        _demos_in_period_q(start_dt, end_dt)
    )


def _clamp_date(d: date | None, start: date, end: date) -> date | None:
    if d is None:
        return None
    if d < start:
        return start
    if d > end:
        return end
    return d


def _accumulate_demo_days(queryset, start, end, start_dt, end_dt, dest):
    """Bucket demos by scheduled day if in-range, otherwise by created day."""
    in_start = queryset.filter(start_time__gte=start_dt, start_time__lt=end_dt)
    for row in in_start.values("start_time__date").annotate(n=Count("id")):
        d = _clamp_date(row["start_time__date"], start, end)
        if d:
            dest[_ymd(d)] += row["n"]

    created_only = queryset.exclude(
        start_time__gte=start_dt, start_time__lt=end_dt
    )
    for row in created_only.values("created_at__date").annotate(n=Count("id")):
        d = _clamp_date(row["created_at__date"], start, end)
        if d:
            dest[_ymd(d)] += row["n"]



def _range_window(start: date, end: date):
    from apps.dashboard.api.insights._shared import range_window

    return range_window(start, end)


def _bucketize(rows, *, key_field: str, labels: dict) -> list[dict]:
    out = []
    for row in rows:
        raw = row.get(key_field) or "unknown"
        label = labels.get(raw) or str(raw).replace("_", " ").strip().title() or "Other"
        out.append({"key": raw, "label": label, "count": int(row.get("c") or 0)})
    return sorted(out, key=lambda r: (-r["count"], r["label"].lower()))


def _parse_date(value, fallback):
    if not value:
        return fallback
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return fallback


def _pct_change(current, previous, *, min_base_for_pct: int = 5, cap_pct: float = 300):
    """
    Format period-over-period change for dashboard KPI cards.

    - No prior data + current > 0 → "New"
    - Both zero → "—"
    - Equal non-zero → "0%"
    - Small prior period (< min_base_for_pct) → absolute delta (+7, -3)
    - Otherwise → signed % capped at cap_pct
    """
    current_f = float(current or 0)
    previous_f = float(previous or 0)

    if previous_f == 0:
        if current_f == 0:
            return "—"
        return "New"

    delta = current_f - previous_f
    if delta == 0:
        return "0%"

    if previous_f < min_base_for_pct:
        sign = "+" if delta > 0 else ""
        if delta == int(delta):
            return f"{sign}{int(delta)}"
        return f"{sign}{round(delta, 1)}"

    pct = round((delta / previous_f) * 1000) / 10
    if abs(pct) > cap_pct:
        sign = "+" if pct > 0 else "-"
        return f"{sign}{cap_pct}%+"
    sign = "+" if pct > 0 else ""
    return f"{sign}{pct}%"


def _previous_period(start: date, end: date):
    days = (end - start).days + 1
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=days - 1)
    return prev_start, prev_end


def _ymd(d: date) -> str:
    return d.strftime("%Y-%m-%d")


def _label_for_day(d: date, total_days: int) -> str:
    day = str(d.day)
    month = d.strftime("%b")
    year = d.strftime("%Y")
    if total_days <= 31:
        return f"{day} {month}"
    if total_days <= 92:
        return f"{month} {day}"
    return f"{month} {year}"


def _each_day(start: date, end: date):
    cur = start
    while cur <= end:
        yield cur
        cur += timedelta(days=1)
