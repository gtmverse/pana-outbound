"""
GET /api/v1/<workspace_id>/dashboard/insights/activity/

Returns recent LeadActivity rows for leads in the current Insights selection.
"""

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.leads.models import LeadActivity

from ._shared import (
    InsightsFilters,
    avatar_url,
    leads_queryset,
    require_membership,
)


def _user_block(user):
    if not user:
        return None
    name = (user.name or "").strip() or (user.email or "").split("@")[0]
    return {
        "id": str(user.id),
        "name": name,
        "email": user.email or "",
        "avatar_url": avatar_url(user),
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def insights_activity_view(request, workspace_id):
    denied = require_membership(request, workspace_id)
    if denied is not None:
        return denied

    filters = InsightsFilters.from_request(request, workspace_id)

    try:
        limit = int(request.GET.get("limit") or 40)
    except (TypeError, ValueError):
        limit = 40
    limit = max(1, min(limit, 200))

    events: list[dict] = []

    lead_ids = list(
        leads_queryset(filters).values_list("id", flat=True)[: limit * 2]
    )
    if lead_ids:
        lead_activities = (
            LeadActivity.objects.filter(lead_id__in=lead_ids)
            .select_related("user", "lead")
            .order_by("-created_at")[: limit * 2]
        )
        for la in lead_activities:
            events.append(
                {
                    "type": f"lead.{la.action}",
                    "at": la.created_at.isoformat(),
                    "user": _user_block(la.user),
                    "title": (la.action or "lead_activity").replace("_", " ").title(),
                    "subtitle": la.lead.display_name or la.lead.email or "",
                    "lead_id": str(la.lead_id) if la.lead_id else None,
                }
            )

    events.sort(key=lambda e: e["at"], reverse=True)
    return Response(
        {
            "period": {"start": str(filters.start), "end": str(filters.end)},
            "results": events[:limit],
            "total": len(events),
        },
        status=status.HTTP_200_OK,
    )
