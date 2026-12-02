"""
Shared helpers for the Insights API.

- Date parsing / previous-period helpers.
- Permission check (reused across every insights endpoint).
- The central `InsightsFilters` dataclass that resolves the shared query
  parameters (`start`, `end`, `team_id`, `member_id`) once per request and
  exposes them to the aggregation functions.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Optional

from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response

from apps.leads.services.lead_list_queryset import workspace_leads_queryset
from apps.workspaces.models import WorkspaceMembership


def parse_date(value, fallback: date) -> date:
    if not value:
        return fallback
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return fallback


def previous_period(start: date, end: date) -> tuple[date, date]:
    days = (end - start).days + 1
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=days - 1)
    return prev_start, prev_end


def pct_change(current: float, previous: float) -> str:
    if previous == 0:
        return "+100%" if current > 0 else "—"
    p = round(((current - previous) / previous) * 1000) / 10
    sign = "+" if p >= 0 else ""
    return f"{sign}{p}%"


def range_window(start: date, end: date) -> tuple[datetime, datetime]:
    """Turn an inclusive [start, end] date range into [start_dt, end_dt)."""
    tz = timezone.get_current_timezone()
    start_dt = datetime.combine(start, time.min).replace(tzinfo=tz)
    end_dt = (datetime.combine(end, time.min) + timedelta(days=1)).replace(tzinfo=tz)
    return start_dt, end_dt


def require_membership(request, workspace_id) -> Optional[Response]:
    """Return a 403 Response if the user is not an active member, else None."""
    exists = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).exists()
    if not exists:
        return Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


@dataclass
class InsightsFilters:
    workspace_id: str
    start: date
    end: date
    prev_start: date
    prev_end: date
    team_id: str
    member_id: str

    @property
    def range(self) -> tuple[datetime, datetime]:
        return range_window(self.start, self.end)

    @property
    def prev_range(self) -> tuple[datetime, datetime]:
        return range_window(self.prev_start, self.prev_end)

    @classmethod
    def from_request(cls, request, workspace_id) -> "InsightsFilters":
        today = date.today()
        start = parse_date(request.GET.get("start"), today - timedelta(days=29))
        end = parse_date(request.GET.get("end"), today)
        if start > end:
            start, end = end, start
        prev_start, prev_end = previous_period(start, end)
        return cls(
            workspace_id=str(workspace_id),
            start=start,
            end=end,
            prev_start=prev_start,
            prev_end=prev_end,
            team_id=(request.GET.get("team_id") or "all").strip() or "all",
            member_id=(request.GET.get("member_id") or "all").strip() or "all",
        )


def leads_queryset(filters: InsightsFilters, *, use_prev: bool = False):
    start_dt, end_dt = filters.prev_range if use_prev else filters.range
    qs = workspace_leads_queryset(filters.workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )
    if filters.team_id != "all":
        qs = qs.filter(team_id=filters.team_id)
    if filters.member_id != "all":
        qs = qs.filter(captured_by_id=filters.member_id)
    from apps.leads.services.lead_list_queryset import exclude_crm_imported_leads

    return exclude_crm_imported_leads(qs)


def crm_imported_leads_queryset(filters: InsightsFilters, *, use_prev: bool = False):
    """CRM-synced leads only — for separate Insights cards/charts."""
    start_dt, end_dt = filters.prev_range if use_prev else filters.range
    qs = workspace_leads_queryset(filters.workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )
    if filters.team_id != "all":
        qs = qs.filter(team_id=filters.team_id)
    if filters.member_id != "all":
        qs = qs.filter(captured_by_id=filters.member_id)
    from apps.leads.services.lead_list_queryset import only_crm_imported_leads

    return only_crm_imported_leads(qs)


def avatar_url(user) -> Optional[str]:
    metadata = getattr(user, "metadata", None) or {}
    return (
        metadata.get("profile_picture")
        or metadata.get("google_picture")
        or None
    )


def ymd(d: date) -> str:
    return d.strftime("%Y-%m-%d")


def each_day(start: date, end: date):
    cur = start
    while cur <= end:
        yield cur
        cur += timedelta(days=1)
