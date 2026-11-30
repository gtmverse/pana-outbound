"""
GET /api/v1/<workspace_id>/dashboard/insights/events/

Returns per-event rows for the events performance table:
  id, name, status, start_date, end_date, leads_count, expected_leads,
  goal_pct, pipeline (expected_revenue).
"""

from django.db.models import Count
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.events.models import Event

from ._shared import InsightsFilters, leads_queryset, require_membership


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def insights_events_view(request, workspace_id):
    denied = require_membership(request, workspace_id)
    if denied is not None:
        return denied

    filters = InsightsFilters.from_request(request, workspace_id)

    leads_qs = leads_queryset(filters).exclude(event_id=None)
    leads_by_event = {
        row["event_id"]: row["c"]
        for row in leads_qs.values("event_id").annotate(c=Count("id"))
    }

    events_qs = Event.objects.filter(workspace_id=filters.workspace_id)
    if filters.event_id != "all":
        events_qs = events_qs.filter(id=filters.event_id)
    if filters.team_id != "all":
        events_qs = events_qs.filter(team_id=filters.team_id)

    rows = []
    for ev in events_qs.select_related("team"):
        leads_count = int(leads_by_event.get(ev.id, 0) or 0)
        expected = int(ev.expected_leads or 0)
        goal_pct = (leads_count / expected * 100.0) if expected > 0 else None
        rows.append(
            {
                "id": str(ev.id),
                "name": ev.name,
                "status": ev.status,
                "start_date": str(ev.start_date) if ev.start_date else None,
                "end_date": str(ev.end_date) if ev.end_date else None,
                "team_id": str(ev.team_id) if ev.team_id else None,
                "team_name": ev.team.name if ev.team_id and ev.team else None,
                "leads_count": leads_count,
                "expected_leads": expected,
                "goal_pct": round(goal_pct, 1) if goal_pct is not None else None,
                "pipeline": float(ev.expected_revenue or 0),
            }
        )

    rows.sort(key=lambda r: (-r["leads_count"], (r["name"] or "").lower()))

    return Response(
        {
            "period": {"start": str(filters.start), "end": str(filters.end)},
            "results": rows,
            "total": len(rows),
        },
        status=status.HTTP_200_OK,
    )
