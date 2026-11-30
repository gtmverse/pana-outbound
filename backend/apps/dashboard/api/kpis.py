"""
GET /api/v1/<workspace_id>/dashboard/kpis/

Returns KPI summary cards for the dashboard:
  - total_contacts  (all-time WorkspaceContact people stock)
  - leads_captured  (+ growth vs previous period; excludes CRM imports)
  - demo_bookings   (+ growth)
  - events_count
  - revenue_influenced (+ growth)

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

from ..services.dashboard_data import build_kpis_payload, parse_dashboard_dates


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard_kpis_view(request, workspace_id):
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
        build_kpis_payload(workspace_id, start, end, event_id_param),
        status=status.HTTP_200_OK,
    )
