"""
GET /api/v1/<workspace_id>/dashboard/top-performers/

Workspace-wide leaderboard of team members, ranked by leads captured.
Powers the "Top performers" card on the main dashboard.

Query params
------------
metric    total | leads           (default: total; both rank by leads)
limit     int                     (default: 10, clamped to [1, 100])
start     YYYY-MM-DD               inclusive range start (default: 30 days ago)
end       YYYY-MM-DD               inclusive range end   (default: today)

Counts
------
leads_count: workspace leads whose ``captured_at`` falls inside [start, end],
excluding CRM imports, grouped by ``captured_by``.

Users with no leads in the window are excluded from the response.
"""

from datetime import datetime, time, timedelta, date

from django.db.models import Count
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.leads.services.lead_list_queryset import (
    exclude_crm_imported_leads,
    workspace_leads_queryset,
)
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
    if metric not in ("total", "leads"):
        metric = "total"

    try:
        limit = int(request.query_params.get("limit") or 10)
    except (TypeError, ValueError):
        limit = 10
    limit = max(1, min(limit, 100))

    range_start_dt, range_end_dt = _range_window(start, end)
    leads_qs = exclude_crm_imported_leads(
        workspace_leads_queryset(workspace_id).filter(
            captured_at__gte=range_start_dt,
            captured_at__lt=range_end_dt,
            captured_by__isnull=False,
        )
    )
    leads_by_user = {
        row["captured_by"]: row["c"]
        for row in leads_qs.values("captured_by").annotate(c=Count("id"))
    }

    memberships = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user_id__in=set(leads_by_user.keys()),
    ).select_related("user")

    rows = []
    for m in memberships:
        u = m.user
        if not u:
            continue
        leads_count = int(leads_by_user.get(u.id, 0) or 0)
        if not leads_count:
            continue
        rows.append(
            {
                "user_id": str(u.id),
                "name": (u.name or "").strip() or (u.email or "").split("@")[0],
                "email": u.email or "",
                "avatar_url": _avatar_url(u),
                "role": m.role,
                "leads_count": leads_count,
                "total_count": leads_count,
            }
        )
    rows.sort(key=lambda r: (-r["leads_count"], r["name"].lower()))

    return Response(
        {
            "metric": metric,
            "limit": limit,
            "results": rows[:limit],
            "total": len(rows),
            "scope": {"start": str(start), "end": str(end)},
        }
    )
