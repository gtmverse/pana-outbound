"""
Shared dashboard aggregation helpers used by KPI, charts, and bootstrap endpoints.
"""

from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal

from django.db.models import Count, Q, Sum

from apps.events.models import Event
from apps.expenses.models import Budget, Expense
from apps.expenses.models.expense import ExpenseStatus
from apps.leads.models import DemoBooking
from apps.leads.services.lead_list_queryset import (
    exclude_crm_imported_demos,
    exclude_crm_imported_leads,
    only_crm_imported_demos,
    only_crm_imported_leads,
    workspace_leads_queryset,
)

_LEAD_SOURCE_LABELS = {
    "qr": "QR Scan",
    "ocr": "Badge",
    "manual": "Manual Entry",
    "crm": "CRM Sync",
    "hubspot": "HubSpot",
    "pipedrive": "Pipedrive",
    "salesforce": "Salesforce",
    "attio": "Attio",
    "demo_booking": "Demo Booking",
    "csv": "CSV Import",
    "business_card": "Business Card",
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

_BUDGET_HEALTH_LABELS = {
    "on_track": "On track",
    "at_risk": "At risk",
    "over_budget": "Over budget",
    "no_budget": "No budget set",
}


def parse_dashboard_dates(start_raw, end_raw, *, default_days=29):
    today = date.today()
    start = _parse_date(start_raw, today - timedelta(days=default_days))
    end = _parse_date(end_raw, today)
    if start > end:
        start, end = end, start
    return start, end


def build_kpis_payload(workspace_id, start, end, event_id_param="all"):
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

    if event_id_param != "all":
        from apps.leads.services.lead_event_scope import leads_associated_with_event_q

        event_q = leads_associated_with_event_q(workspace_id, event_id_param)
        leads_all = leads_all.filter(event_q)
        prev_leads_all = prev_leads_all.filter(event_q)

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
    prev_lead_agg = prev_leads_qs.aggregate(leads_count=Count("id"))
    crm_agg = crm_leads_qs.aggregate(crm_leads_count=Count("id"))
    prev_crm_agg = prev_crm_leads_qs.aggregate(crm_leads_count=Count("id"))

    leads_count = lead_agg["leads_count"] or 0
    prev_leads_count = prev_lead_agg["leads_count"] or 0
    crm_leads_count = crm_agg["crm_leads_count"] or 0
    prev_crm_leads_count = prev_crm_agg["crm_leads_count"] or 0
    qualified_count = lead_agg["qualified_count"] or 0
    won_count = lead_agg["won_count"] or 0
    demo_leads_count = lead_agg["demo_leads_count"] or 0
    win_rate_percent = round((won_count / leads_count) * 100) if leads_count else 0

    if event_id_param != "all":
        events_count = (
            1
            if Event.objects.filter(
                workspace_id=workspace_id, id=event_id_param
            ).exists()
            else 0
        )
        events_growth = "—"
    else:
        events_count = _events_in_period(workspace_id, start, end).count()
        prev_events_count = _events_in_period(
            workspace_id, prev_start, prev_end
        ).count()
        events_growth = _pct_change(events_count, prev_events_count)

    if event_id_param == "all":
        event_ids_with_leads = (
            leads_qs.exclude(event_id=None)
            .values_list("event_id", flat=True)
            .distinct()
        )
        prev_event_ids_with_leads = (
            prev_leads_qs.exclude(event_id=None)
            .values_list("event_id", flat=True)
            .distinct()
        )
        revenue = (
            Event.objects.filter(
                workspace_id=workspace_id,
                id__in=event_ids_with_leads,
            ).aggregate(total=Sum("expected_revenue"))["total"]
            or Decimal("0")
        )
        prev_revenue = (
            Event.objects.filter(
                workspace_id=workspace_id,
                id__in=prev_event_ids_with_leads,
            ).aggregate(total=Sum("expected_revenue"))["total"]
            or Decimal("0")
        )
    else:
        event_obj = Event.objects.filter(
            workspace_id=workspace_id, id=event_id_param
        ).first()
        revenue = event_obj.expected_revenue if event_obj else Decimal("0")
        prev_revenue = Decimal("0")

    demos_all = _demos_in_period(
        workspace_id, start_dt, end_dt, event_id_param
    )
    prev_demos_all = _demos_in_period(
        workspace_id, prev_start_dt, prev_end_dt, event_id_param
    )

    demo_bookings_qs = exclude_crm_imported_demos(demos_all)
    prev_demo_bookings_qs = exclude_crm_imported_demos(prev_demos_all)
    crm_demos_qs = only_crm_imported_demos(demos_all)
    prev_crm_demos_qs = only_crm_imported_demos(prev_demos_all)

    demo_agg = demo_bookings_qs.aggregate(demo_count=Count("id"))
    prev_demo_agg = prev_demo_bookings_qs.aggregate(demo_count=Count("id"))
    crm_demo_agg = crm_demos_qs.aggregate(crm_demo_count=Count("id"))
    prev_crm_demo_agg = prev_crm_demos_qs.aggregate(crm_demo_count=Count("id"))

    demo_count = demo_agg["demo_count"] or 0
    prev_demo_count = prev_demo_agg["demo_count"] or 0
    crm_demo_count = crm_demo_agg["crm_demo_count"] or 0
    prev_crm_demo_count = prev_crm_demo_agg["crm_demo_count"] or 0

    audience_stats = _audience_stats_for_dashboard(
        workspace_id, start, end, event_id_param
    )

    # All-time people stock (WorkspaceContact). Independent of date / CRM filters.
    from apps.leads.models.workspace_contact import WorkspaceContact

    total_contacts = WorkspaceContact.objects.filter(
        workspace_id=workspace_id
    ).count()

    payload = {
        "period": {"start": str(start), "end": str(end)},
        "prev_period": {"start": str(prev_start), "end": str(prev_end)},
        "total_contacts": total_contacts,
        "leads_captured": leads_count,
        "leads_growth": _pct_change(leads_count, prev_leads_count),
        "qualified": qualified_count,
        "won": won_count,
        "win_rate_percent": win_rate_percent,
        "demo_bookings": demo_count,
        "demo_growth": _pct_change(demo_count, prev_demo_count),
        "demo_leads_captured": demo_leads_count,
        "events_count": events_count,
        "events_growth": events_growth,
        "revenue_influenced": float(revenue),
        "revenue_growth": _pct_change(float(revenue), float(prev_revenue))
        if event_id_param == "all"
        else "—",
        "crm_leads_imported": crm_leads_count,
        "crm_leads_growth": _pct_change(crm_leads_count, prev_crm_leads_count),
        "crm_demo_bookings": crm_demo_count,
        "crm_demo_growth": _pct_change(crm_demo_count, prev_crm_demo_count),
    }
    if audience_stats is not None:
        payload.update(
            {
                "total_attendees": audience_stats["total_attendees"],
                "new_attendees": audience_stats["new_attendees"],
                "returning_attendees": audience_stats["returning_attendees"],
                "new_pct": audience_stats["new_pct"],
            }
        )
    return payload


def build_charts_payload(workspace_id, start, end, event_id_param="all"):
    total_days = (end - start).days + 1
    start_dt, end_dt = _range_window(start, end)

    leads_all = workspace_leads_queryset(workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )
    if event_id_param != "all":
        from apps.leads.services.lead_event_scope import leads_associated_with_event_q

        leads_all = leads_all.filter(
            leads_associated_with_event_q(workspace_id, event_id_param)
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

    demos_by_day = defaultdict(int)
    demos_all = _demos_in_period(
        workspace_id, start_dt, end_dt, event_id_param
    )

    demo_bookings_qs = exclude_crm_imported_demos(demos_all)
    crm_demos_qs = only_crm_imported_demos(demos_all)
    _accumulate_demo_days(
        demo_bookings_qs, start, end, start_dt, end_dt, demos_by_day
    )

    crm_demos_by_day = defaultdict(int)
    _accumulate_demo_days(
        crm_demos_qs, start, end, start_dt, end_dt, crm_demos_by_day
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

    expenses_qs = Expense.objects.filter(
        workspace_id=workspace_id,
        created_at__gte=start_dt,
        created_at__lt=end_dt,
    )
    if event_id_param != "all":
        expenses_qs = expenses_qs.filter(event_id=event_id_param)

    total_expenses = float(
        expenses_qs.aggregate(total=Sum("amount"))["total"] or Decimal("0")
    )

    category_rows = (
        expenses_qs.values("category__name")
        .annotate(amount=Sum("amount"))
        .order_by("-amount")
    )
    expense_breakdown = [
        {
            "name": row["category__name"] or "Uncategorised",
            "amount": float(row["amount"] or 0),
        }
        for row in category_rows
    ]

    budgets_qs = Budget.objects.filter(workspace_id=workspace_id).select_related(
        "event"
    )
    if event_id_param != "all":
        budgets_qs = budgets_qs.filter(event_id=event_id_param)

    budget_vs_actual = []
    for budget in budgets_qs.order_by("-total_spent")[:3]:
        label = budget.title or (
            budget.event.name if budget.event_id and budget.event else "General"
        )
        budget_vs_actual.append(
            {
                "key": str(budget.event_id) if budget.event_id else "none",
                "label": (label or "Budget")[:24],
                "budget": float(budget.total_budget or 0),
                "spent": float(budget.total_spent or 0),
            }
        )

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
        "expenses": {
            "month_start": str(start),
            "month_end": str(end),
            "total_amount": total_expenses,
            "breakdown": expense_breakdown,
        },
        "budget_vs_actual": budget_vs_actual,
    }


def build_secondary_payload(workspace_id, start, end, event_id_param="all"):
    """
    Slim fields for dashboard cards that previously required five full report APIs:
    lead snapshot, metrics strip extras, budget health, event goals.
    """
    start_dt, end_dt = _range_window(start, end)

    # Match insights breakdowns/events: filter by current event_id, not full history.
    leads_all = workspace_leads_queryset(workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )
    if event_id_param != "all":
        leads_all = leads_all.filter(event_id=event_id_param)
    leads_qs = exclude_crm_imported_leads(leads_all)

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

    expenses_qs = Expense.objects.filter(
        workspace_id=workspace_id,
        created_at__gte=start_dt,
        created_at__lt=end_dt,
    )
    if event_id_param != "all":
        expenses_qs = expenses_qs.filter(event_id=event_id_param)
    pending_count = (
        expenses_qs.filter(status=ExpenseStatus.PENDING).count()
    )

    demos_qs = exclude_crm_imported_demos(
        _demos_in_period(workspace_id, start_dt, end_dt, event_id_param)
    )
    demo_agg = demos_qs.aggregate(
        total=Count("id"),
        no_show=Count("id", filter=Q(status__iexact="no-show")),
        converted=Count("id", filter=Q(lead_id__isnull=False)),
    )
    demo_total = demo_agg["total"] or 0
    no_show = demo_agg["no_show"] or 0
    converted = demo_agg["converted"] or 0
    no_show_rate = round((no_show / demo_total) * 100) if demo_total else 0
    conversion_rate = round((converted / demo_total) * 100) if demo_total else 0

    budgets_qs = Budget.objects.filter(
        workspace_id=workspace_id,
        created_at__gte=start_dt,
        created_at__lt=end_dt,
    ).select_related("event")
    if event_id_param != "all":
        budgets_qs = budgets_qs.filter(event_id=event_id_param)

    total_budget = Decimal("0")
    total_spent = Decimal("0")
    health_counter: Counter = Counter()
    for budget in budgets_qs:
        allocated = budget.effective_budget_base or Decimal("0")
        spent = budget.total_spent or Decimal("0")
        total_budget += allocated
        total_spent += spent
        health_counter[_budget_health(budget)] += 1

    utilization_percent = (
        round(float(total_spent / total_budget * 100)) if total_budget > 0 else 0
    )
    by_health = [
        {
            "key": key,
            "label": _BUDGET_HEALTH_LABELS.get(key, key.replace("_", " ").title()),
            "count": count,
        }
        for key, count in health_counter.most_common(12)
    ]

    leads_by_event = {
        row["event_id"]: row["c"]
        for row in leads_qs.exclude(event_id=None)
        .values("event_id")
        .annotate(c=Count("id"))
    }
    events_qs = Event.objects.filter(workspace_id=workspace_id)
    if event_id_param != "all":
        events_qs = events_qs.filter(id=event_id_param)

    event_rows = []
    for ev in events_qs.only(
        "id", "name", "status", "start_date", "end_date", "expected_leads", "expected_revenue"
    ):
        leads_count = int(leads_by_event.get(ev.id, 0) or 0)
        expected = int(ev.expected_leads or 0)
        goal_pct = (leads_count / expected * 100.0) if expected > 0 else None
        event_rows.append(
            {
                "id": str(ev.id),
                "name": ev.name,
                "status": ev.status,
                "start_date": str(ev.start_date) if ev.start_date else None,
                "end_date": str(ev.end_date) if ev.end_date else None,
                "leads_count": leads_count,
                "expected_leads": expected,
                "goal_pct": round(goal_pct, 1) if goal_pct is not None else None,
                "pipeline": float(ev.expected_revenue or 0),
            }
        )
    event_rows.sort(key=lambda r: (-r["leads_count"], (r["name"] or "").lower()))

    return {
        "breakdowns": {
            "lead_status": lead_status,
            "lead_source": lead_source,
        },
        "expenses": {"kpis": {"pending_count": pending_count}},
        "demos": {
            "kpis": {
                "conversion_rate_percent": conversion_rate,
                "no_show_rate_percent": no_show_rate,
            }
        },
        "budgets": {
            "kpis": {"utilization_percent": utilization_percent},
            "breakdowns": {"by_health": by_health},
        },
        "events": {"results": event_rows},
    }


def build_bootstrap_payload(workspace_id, start, end, event_id_param="all"):
    return {
        "kpis": build_kpis_payload(workspace_id, start, end, event_id_param),
        "charts": build_charts_payload(workspace_id, start, end, event_id_param),
        "secondary": build_secondary_payload(
            workspace_id, start, end, event_id_param
        ),
    }


def _demos_in_period_q(start_dt, end_dt):
    """Demos scheduled in the window, or created in the window.

    Future-dated bookings still count when they were booked recently.
    Same rule as frontend dashboardAggregates.bookingInDemoWindow.
    """
    return Q(start_time__gte=start_dt, start_time__lt=end_dt) | Q(
        created_at__gte=start_dt, created_at__lt=end_dt
    )


def _demos_in_period(workspace_id, start_dt, end_dt, event_id_param="all"):
    qs = DemoBooking.objects.filter(workspace_id=workspace_id).filter(
        _demos_in_period_q(start_dt, end_dt)
    )
    if event_id_param != "all":
        qs = qs.filter(workspace_event_id=event_id_param)
    return qs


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


def _events_in_period(workspace_id, start: date, end: date):
    """Events whose dates overlap [start, end]."""
    return Event.objects.filter(workspace_id=workspace_id).filter(
        Q(start_date__lte=end) | Q(start_date__isnull=True),
        Q(end_date__gte=start) | Q(end_date__isnull=True),
    )


def _audience_stats_for_dashboard(workspace_id, start, end, event_id_param):
    from apps.dashboard.api.insights._shared import range_window
    from apps.leads.services.lead_audience_stats import (
        compute_all_events_audience_stats,
        compute_lead_audience_stats,
    )

    if event_id_param != "all":
        return compute_lead_audience_stats(workspace_id, event_id_param)

    start_dt, end_dt = range_window(start, end)
    return compute_all_events_audience_stats(workspace_id, start_dt, end_dt)


def _range_window(start: date, end: date):
    from apps.dashboard.api.insights._shared import range_window

    return range_window(start, end)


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
