"""
GET /api/v1/<workspace_id>/dashboard/insights/summary/

Returns the 8 KPI cards for the Insights page:
  - pipeline_influenced (+ growth)
  - leads_captured       (+ growth)
  - card_views           (+ growth)
  - card_scans           (+ growth)
  - contact_downloads    (+ growth)
  - link_taps            (+ growth)
  - active_members       (+ growth)
  - events_run           (+ growth)
"""

from decimal import Decimal

from django.db.models import Q, Sum
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.events.models import Event
from apps.workspaces.models import WorkspaceMembership

from ._shared import (
    InsightsFilters,
    crm_imported_leads_queryset,
    downloads_queryset,
    leads_queryset,
    pct_change,
    require_membership,
    scans_queryset,
    taps_queryset,
    views_queryset,
)


def _events_queryset(filters: InsightsFilters, *, use_prev: bool = False):
    """Events that ran (had any date overlap with) the selected window."""
    start_dt, end_dt = filters.prev_range if use_prev else filters.range
    start_d = start_dt.date()
    end_d = (end_dt).date()  # exclusive, but we compare on start_date/end_date
    qs = Event.objects.filter(workspace_id=filters.workspace_id)
    if filters.event_id != "all":
        qs = qs.filter(id=filters.event_id)
    if filters.team_id != "all":
        qs = qs.filter(team_id=filters.team_id)
    qs = qs.filter(
        Q(start_date__lt=end_d) | Q(start_date__isnull=True),
        Q(end_date__gte=start_d) | Q(end_date__isnull=True),
    )
    return qs


def _active_members(filters: InsightsFilters, *, use_prev: bool = False):
    """Members with at least one captured lead or card interaction in the window."""
    leads_qs = leads_queryset(filters, use_prev=use_prev).exclude(
        captured_by__isnull=True
    )
    scans_qs = scans_queryset(filters, use_prev=use_prev)
    views_qs = views_queryset(filters, use_prev=use_prev)
    taps_qs = taps_queryset(filters, use_prev=use_prev)
    downloads_qs = downloads_queryset(filters, use_prev=use_prev)

    member_ids: set = set()
    member_ids.update(leads_qs.values_list("captured_by_id", flat=True).distinct())
    member_ids.update(
        scans_qs.values_list("business_card__user_id", flat=True).distinct()
    )
    member_ids.update(
        views_qs.values_list("business_card__user_id", flat=True).distinct()
    )
    member_ids.update(
        taps_qs.values_list("business_card__user_id", flat=True).distinct()
    )
    member_ids.update(
        downloads_qs.values_list("business_card__user_id", flat=True).distinct()
    )
    member_ids.discard(None)
    if filters.member_id != "all":
        member_ids = {mid for mid in member_ids if str(mid) == str(filters.member_id)}
    return member_ids


def _pipeline_influenced(filters: InsightsFilters, *, use_prev: bool = False) -> Decimal:
    leads_qs = leads_queryset(filters, use_prev=use_prev)
    event_ids = (
        leads_qs.exclude(event_id=None).values_list("event_id", flat=True).distinct()
    )
    total = (
        Event.objects.filter(
            workspace_id=filters.workspace_id, id__in=event_ids
        ).aggregate(total=Sum("expected_revenue"))["total"]
        or Decimal("0")
    )
    return total


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def insights_summary_view(request, workspace_id):
    denied = require_membership(request, workspace_id)
    if denied is not None:
        return denied

    filters = InsightsFilters.from_request(request, workspace_id)

    leads_now = leads_queryset(filters).count()
    leads_prev = leads_queryset(filters, use_prev=True).count()
    crm_leads_now = crm_imported_leads_queryset(filters).count()
    crm_leads_prev = crm_imported_leads_queryset(filters, use_prev=True).count()

    scans_now = scans_queryset(filters).count()
    scans_prev = scans_queryset(filters, use_prev=True).count()

    views_now = views_queryset(filters).count()
    views_prev = views_queryset(filters, use_prev=True).count()

    downloads_now = downloads_queryset(filters).count()
    downloads_prev = downloads_queryset(filters, use_prev=True).count()

    taps_now = taps_queryset(filters).count()
    taps_prev = taps_queryset(filters, use_prev=True).count()

    active_now = len(_active_members(filters))
    active_prev = len(_active_members(filters, use_prev=True))

    events_now = _events_queryset(filters).count()
    events_prev = _events_queryset(filters, use_prev=True).count()

    pipeline_now = float(_pipeline_influenced(filters))
    pipeline_prev = float(_pipeline_influenced(filters, use_prev=True))

    return Response(
        {
            "period": {"start": str(filters.start), "end": str(filters.end)},
            "prev_period": {
                "start": str(filters.prev_start),
                "end": str(filters.prev_end),
            },
            "pipeline_influenced": pipeline_now,
            "pipeline_growth": pct_change(pipeline_now, pipeline_prev),
            "leads_captured": leads_now,
            "leads_growth": pct_change(leads_now, leads_prev),
            "crm_leads_imported": crm_leads_now,
            "crm_leads_growth": pct_change(crm_leads_now, crm_leads_prev),
            "card_views": views_now,
            "views_growth": pct_change(views_now, views_prev),
            "card_scans": scans_now,
            "scans_growth": pct_change(scans_now, scans_prev),
            "contact_downloads": downloads_now,
            "downloads_growth": pct_change(downloads_now, downloads_prev),
            "link_taps": taps_now,
            "taps_growth": pct_change(taps_now, taps_prev),
            "active_members": active_now,
            "active_members_growth": pct_change(active_now, active_prev),
            "events_run": events_now,
            "events_growth": pct_change(events_now, events_prev),
        },
        status=status.HTTP_200_OK,
    )
