"""
GET /api/v1/<workspace_id>/dashboard/insights/summary/

Returns the KPI cards for the Insights page:
  - leads_captured       (+ growth)
  - crm_leads_imported   (+ growth)
  - active_members       (+ growth)
"""

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from ._shared import (
    InsightsFilters,
    crm_imported_leads_queryset,
    leads_queryset,
    pct_change,
    require_membership,
)


def _active_members(filters: InsightsFilters, *, use_prev: bool = False):
    """Members with at least one captured lead in the window."""
    member_ids = set(
        leads_queryset(filters, use_prev=use_prev)
        .exclude(captured_by__isnull=True)
        .values_list("captured_by_id", flat=True)
        .distinct()
    )
    member_ids.discard(None)
    if filters.member_id != "all":
        member_ids = {mid for mid in member_ids if str(mid) == str(filters.member_id)}
    return member_ids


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
    active_now = len(_active_members(filters))
    active_prev = len(_active_members(filters, use_prev=True))

    return Response(
        {
            "period": {"start": str(filters.start), "end": str(filters.end)},
            "prev_period": {
                "start": str(filters.prev_start),
                "end": str(filters.prev_end),
            },
            "leads_captured": leads_now,
            "leads_growth": pct_change(leads_now, leads_prev),
            "crm_leads_imported": crm_leads_now,
            "crm_leads_growth": pct_change(crm_leads_now, crm_leads_prev),
            "active_members": active_now,
            "active_members_growth": pct_change(active_now, active_prev),
        },
        status=status.HTTP_200_OK,
    )
