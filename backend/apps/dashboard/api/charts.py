"""
GET /api/v1/<workspace_id>/dashboard/charts/

Returns data for:
  1. Event-engagement line chart  — daily leads + demos per calendar day
  2. Total-expenses pie chart     — total amount + per-category breakdown

Query params:
  start       YYYY-MM-DD  inclusive range start
  end         YYYY-MM-DD  inclusive range end
  event_id    UUID | "all"  (default "all")
"""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from apps.workspaces.models import WorkspaceMembership

from ..services.dashboard_data import build_charts_payload, parse_dashboard_dates


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard_charts_view(request, workspace_id):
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

    start, end = parse_dashboard_dates(
        request.GET.get("start"),
        request.GET.get("end"),
    )
    event_id_param = request.GET.get("event_id", "all")

    return Response(
        build_charts_payload(workspace_id, start, end, event_id_param),
        status=status.HTTP_200_OK,
    )
