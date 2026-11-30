"""
Shared helpers for the Insights API.

- Date parsing / previous-period helpers.
- Permission check (reused across every insights endpoint).
- The central `InsightsFilters` dataclass that resolves the shared query
  parameters (`start`, `end`, `event_id`, `team_id`, `member_id`) once per
  request and exposes them to the aggregation functions.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Optional

from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response

from apps.leads.models import Lead
from apps.leads.services.lead_list_queryset import workspace_leads_queryset
from apps.users.models import (
    BusinessCardContactDownload,
    BusinessCardLinkTap,
    BusinessCardScan,
    BusinessCardView,
)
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


def _uuid_or_all(raw) -> str:
    """A valid UUID string, else "all" (so a bad value can't 500 the query)."""
    value = (raw or "").strip()
    try:
        return str(uuid.UUID(value))
    except (ValueError, AttributeError, TypeError):
        return "all"


@dataclass
class InsightsFilters:
    workspace_id: str
    start: date
    end: date
    prev_start: date
    prev_end: date
    event_id: str
    team_id: str
    member_id: str
    # Optional: restrict card analytics (views/scans/saves/taps) to one card.
    card_id: str = "all"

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
            event_id=(request.GET.get("event_id") or "all").strip() or "all",
            team_id=(request.GET.get("team_id") or "all").strip() or "all",
            member_id=(request.GET.get("member_id") or "all").strip() or "all",
            card_id=_uuid_or_all(request.GET.get("card_id")),
        )


def leads_queryset(filters: InsightsFilters, *, use_prev: bool = False):
    start_dt, end_dt = filters.prev_range if use_prev else filters.range
    qs = workspace_leads_queryset(filters.workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )
    if filters.event_id != "all":
        qs = qs.filter(event_id=filters.event_id)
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
    if filters.event_id != "all":
        qs = qs.filter(event_id=filters.event_id)
    if filters.team_id != "all":
        qs = qs.filter(team_id=filters.team_id)
    if filters.member_id != "all":
        qs = qs.filter(captured_by_id=filters.member_id)
    from apps.leads.services.lead_list_queryset import only_crm_imported_leads

    return only_crm_imported_leads(qs)


def _card_owner_filter(filters: InsightsFilters):
    """Kwargs restricting a card-analytics QS to owners visible under filters."""
    kwargs: dict = {
        "business_card__workspace_id": filters.workspace_id,
        "business_card__user__isnull": False,
    }
    if filters.member_id != "all":
        kwargs["business_card__user_id"] = filters.member_id
    if filters.team_id != "all":
        kwargs["business_card__user__team_memberships__team_id"] = filters.team_id
    if filters.card_id != "all":
        kwargs["business_card_id"] = filters.card_id
    return kwargs


def scans_queryset(filters: InsightsFilters, *, use_prev: bool = False):
    start_dt, end_dt = filters.prev_range if use_prev else filters.range
    qs = BusinessCardScan.objects.filter(
        scanned_at__gte=start_dt,
        scanned_at__lt=end_dt,
        **_card_owner_filter(filters),
    )
    return qs.distinct()


def views_queryset(filters: InsightsFilters, *, use_prev: bool = False):
    start_dt, end_dt = filters.prev_range if use_prev else filters.range
    return BusinessCardView.objects.filter(
        viewed_at__gte=start_dt,
        viewed_at__lt=end_dt,
        **_card_owner_filter(filters),
    ).distinct()


def downloads_queryset(filters: InsightsFilters, *, use_prev: bool = False):
    start_dt, end_dt = filters.prev_range if use_prev else filters.range
    return BusinessCardContactDownload.objects.filter(
        downloaded_at__gte=start_dt,
        downloaded_at__lt=end_dt,
        **_card_owner_filter(filters),
    ).distinct()


def taps_queryset(filters: InsightsFilters, *, use_prev: bool = False):
    start_dt, end_dt = filters.prev_range if use_prev else filters.range
    return BusinessCardLinkTap.objects.filter(
        tapped_at__gte=start_dt,
        tapped_at__lt=end_dt,
        **_card_owner_filter(filters),
    ).distinct()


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
