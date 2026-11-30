"""
Event Top Performers endpoint.

GET /v1/<workspace_id>/events/<event_id>/top-performers/?metric=total|leads|scans&limit=10

Aggregates per workspace member for a single event:
- leads_count: Lead rows where event=<event> and captured_by=<user>.
- scans_count: BusinessCardScan rows for the user's BusinessCards in this
  workspace, restricted to the event's date window when both start/end are
  set; otherwise falls back to all-time scans on the user's workspace cards.

Users with zero activity on BOTH metrics are excluded. Default ordering is
by the combined total (leads + scans) descending so a member who only has
scans still shows up even when leads are zero.
"""

from datetime import datetime, time, timedelta

from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.event import Event
from apps.leads.models import Lead
from apps.users.models import BusinessCardScan
from apps.workspaces.models import WorkspaceMembership
from common.mixins import WorkspaceModulePermissionMixin


def _scan_window(event):
    """Return (start_dt, end_dt) tz-aware datetime window for scans, or (None, None)."""
    if not event.start_date or not event.end_date:
        return None, None
    tz = timezone.get_current_timezone()
    start_dt = datetime.combine(event.start_date, time.min).replace(tzinfo=tz)
    end_dt = (
        datetime.combine(event.end_date, time.min) + timedelta(days=1)
    ).replace(tzinfo=tz)
    return start_dt, end_dt


def _avatar_url(user):
    metadata = getattr(user, "metadata", None) or {}
    return (
        metadata.get("profile_picture")
        or metadata.get("google_picture")
        or None
    )


class EventTopPerformersView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'leads'
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        event = get_object_or_404(Event, id=event_id, workspace_id=workspace_id)

        metric = (request.query_params.get("metric") or "total").lower()
        if metric not in ("total", "leads", "scans"):
            metric = "total"
        try:
            limit = int(request.query_params.get("limit") or 10)
        except (TypeError, ValueError):
            limit = 10
        limit = max(1, min(limit, 100))

        from apps.leads.services.lead_event_scope import leads_associated_with_event_q

        leads_by_user = {
            row["captured_by"]: row["c"]
            for row in Lead.objects.filter(
                leads_associated_with_event_q(workspace_id, event_id),
                captured_by__isnull=False,
            )
            .values("captured_by")
            .annotate(c=Count("id"))
        }

        start_dt, end_dt = _scan_window(event)
        scans_qs = BusinessCardScan.objects.filter(
            business_card__workspace_id=workspace_id,
            business_card__user__isnull=False,
        )
        if start_dt and end_dt:
            scans_qs = scans_qs.filter(scanned_at__gte=start_dt, scanned_at__lt=end_dt)
        scans_by_user = {
            row["business_card__user"]: row["c"]
            for row in scans_qs.values("business_card__user").annotate(
                c=Count("id")
            )
        }

        user_ids = set(leads_by_user.keys()) | set(scans_by_user.keys())
        if not user_ids:
            return Response(
                {
                    "metric": metric,
                    "limit": limit,
                    "results": [],
                    "total": 0,
                    "scan_window": {
                        "start": start_dt.isoformat() if start_dt else None,
                        "end": end_dt.isoformat() if end_dt else None,
                        "all_time_fallback": start_dt is None,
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
                "scan_window": {
                    "start": start_dt.isoformat() if start_dt else None,
                    "end": end_dt.isoformat() if end_dt else None,
                    "all_time_fallback": start_dt is None,
                },
            }
        )
