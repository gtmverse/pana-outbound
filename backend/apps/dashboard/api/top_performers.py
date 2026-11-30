"""
GET /api/v1/<workspace_id>/dashboard/top-performers/

Workspace-wide leaderboard of team members, ranked by leads captured and/or
business card scans. Powers the "Top performers" card on the main dashboard.

Unlike the event-scoped endpoint at
``/v1/<workspace_id>/events/<event_id>/top-performers/`` which is tied to a
single event, this endpoint aggregates across every event in the workspace
and honours the dashboard's global filters.

Query params
------------
metric    total | leads | scans   (default: total)
limit     int                     (default: 10, clamped to [1, 100])
event_id  UUID | "all"            (default: "all")
start     YYYY-MM-DD               inclusive range start (default: 30 days ago)
end       YYYY-MM-DD               inclusive range end   (default: today)

Counts
------
leads_count: Lead rows where ``event.workspace_id == workspace`` and
``captured_at`` falls inside [start, end], optionally restricted to a single
event.

scans_count: BusinessCardScan rows for the user's BusinessCards in this
workspace, within the same date window. When an event filter is applied we
further restrict scans to the event's date window (intersected with [start,
end]) so the leaderboard stays aligned with the chosen event.

Users with zero activity on BOTH metrics are excluded from the response.
"""

from datetime import datetime, time, timedelta, date

from django.db.models import Count
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.events.models.event import Event
from apps.leads.models import Lead
from apps.leads.services.lead_list_queryset import workspace_leads_queryset
from apps.users.models import BusinessCardScan
from apps.workspaces.models import WorkspaceMembership


def _parse_date(value, fallback):
    if not value:
        return fallback
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return fallback


def _avatar_url(user):
    metadata = getattr(user, "metadata", None) or {}
    return (
        metadata.get("profile_picture")
        or metadata.get("google_picture")
        or None
    )


def _event_date_window(event):
    """Return tz-aware (start_dt, end_dt) covering the event's scheduled days.

    Returns ``(None, None)`` if the event does not have both start and end
    dates so callers can decide whether to fall back to all-time scans.
    """
    if not event or not event.start_date or not event.end_date:
        return None, None
    tz = timezone.get_current_timezone()
    start_dt = datetime.combine(event.start_date, time.min).replace(tzinfo=tz)
    end_dt = (
        datetime.combine(event.end_date, time.min) + timedelta(days=1)
    ).replace(tzinfo=tz)
    return start_dt, end_dt


def _range_window(start: date, end: date):
    """Convert inclusive date range into tz-aware datetime window [start, end+1)."""
    tz = timezone.get_current_timezone()
    start_dt = datetime.combine(start, time.min).replace(tzinfo=tz)
    end_dt = (
        datetime.combine(end, time.min) + timedelta(days=1)
    ).replace(tzinfo=tz)
    return start_dt, end_dt


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def dashboard_top_performers_view(request, workspace_id):
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()
    if not membership:
        return Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )

    today = date.today()
    start = _parse_date(request.GET.get("start"), today - timedelta(days=29))
    end = _parse_date(request.GET.get("end"), today)
    if start > end:
        start, end = end, start

    metric = (request.query_params.get("metric") or "total").lower()
    if metric not in ("total", "leads", "scans"):
        metric = "total"

    try:
        limit = int(request.query_params.get("limit") or 10)
    except (TypeError, ValueError):
        limit = 10
    limit = max(1, min(limit, 100))

    event_id_param = request.GET.get("event_id") or "all"
    scoped_event = None
    if event_id_param and event_id_param != "all":
        scoped_event = (
            Event.objects.filter(id=event_id_param, workspace_id=workspace_id)
            .first()
        )
        if not scoped_event:
            event_id_param = "all"

    range_start_dt, range_end_dt = _range_window(start, end)

    # ------------------------------------------------------------------
    # Leads aggregation
    # ------------------------------------------------------------------
    leads_qs = workspace_leads_queryset(workspace_id).filter(
        captured_at__gte=range_start_dt,
        captured_at__lt=range_end_dt,
        captured_by__isnull=False,
    )
    from apps.leads.services.lead_list_queryset import exclude_crm_imported_leads

    leads_qs = exclude_crm_imported_leads(leads_qs)
    if scoped_event:
        from apps.leads.services.lead_event_scope import leads_associated_with_event_q

        leads_qs = leads_qs.filter(
            leads_associated_with_event_q(workspace_id, scoped_event.id)
        )

    leads_by_user = {
        row["captured_by"]: row["c"]
        for row in leads_qs.values("captured_by").annotate(c=Count("id"))
    }

    # ------------------------------------------------------------------
    # Scans aggregation
    # ------------------------------------------------------------------
    scans_qs = BusinessCardScan.objects.filter(
        business_card__workspace_id=workspace_id,
        business_card__user__isnull=False,
        scanned_at__gte=range_start_dt,
        scanned_at__lt=range_end_dt,
    )

    # When a specific event is selected, intersect the scan window with the
    # event's scheduled days so a "conference last week" filter doesn't pick
    # up stray scans from today.
    if scoped_event:
        ev_start, ev_end = _event_date_window(scoped_event)
        if ev_start and ev_end:
            effective_start = max(range_start_dt, ev_start)
            effective_end = min(range_end_dt, ev_end)
            if effective_start < effective_end:
                scans_qs = scans_qs.filter(
                    scanned_at__gte=effective_start,
                    scanned_at__lt=effective_end,
                )
            else:
                # Event window is completely outside the requested date range.
                scans_qs = scans_qs.none()

    scans_by_user = {
        row["business_card__user"]: row["c"]
        for row in scans_qs.values("business_card__user").annotate(c=Count("id"))
    }

    user_ids = set(leads_by_user.keys()) | set(scans_by_user.keys())
    if not user_ids:
        return Response(
            {
                "metric": metric,
                "limit": limit,
                "results": [],
                "total": 0,
                "scope": {
                    "event_id": str(scoped_event.id) if scoped_event else "all",
                    "event_name": scoped_event.name if scoped_event else None,
                    "start": str(start),
                    "end": str(end),
                },
            }
        )

    memberships = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user_id__in=user_ids,
    ).select_related("user")
    members_by_id = {m.user_id: m for m in memberships}

    rows = []
    for uid in user_ids:
        m = members_by_id.get(uid)
        if not m or not m.user:
            continue
        u = m.user
        name = (u.name or "").strip() or (u.email or "").split("@")[0]
        leads_count = int(leads_by_user.get(uid, 0) or 0)
        scans_count = int(scans_by_user.get(uid, 0) or 0)
        rows.append(
            {
                "user_id": str(u.id),
                "name": name,
                "email": u.email or "",
                "avatar_url": _avatar_url(u),
                "role": m.role,
                "leads_count": leads_count,
                "scans_count": scans_count,
                "total_count": leads_count + scans_count,
            }
        )

    rows = [r for r in rows if r["leads_count"] or r["scans_count"]]

    def sort_key(r):
        if metric == "leads":
            return (-r["leads_count"], -r["scans_count"], r["name"].lower())
        if metric == "scans":
            return (-r["scans_count"], -r["leads_count"], r["name"].lower())
        return (
            -r["total_count"],
            -r["leads_count"],
            -r["scans_count"],
            r["name"].lower(),
        )

    rows.sort(key=sort_key)

    total = len(rows)
    results = rows[:limit]
    return Response(
        {
            "metric": metric,
            "limit": limit,
            "results": results,
            "total": total,
            "scope": {
                "event_id": str(scoped_event.id) if scoped_event else "all",
                "event_name": scoped_event.name if scoped_event else None,
                "start": str(start),
                "end": str(end),
            },
        }
    )
