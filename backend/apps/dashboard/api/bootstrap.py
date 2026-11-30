"""
GET /api/v1/<workspace_id>/dashboard/bootstrap/

Single round-trip for dashboard initial load: KPI cards + chart data.
"""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from apps.workspaces.models import WorkspaceMembership
from common.cache_utils import get_or_set
from ..services.cache_version import dashboard_cache_version

from ..services.dashboard_data import (
    build_bootstrap_payload,
    parse_dashboard_dates,
)

DASHBOARD_BOOTSTRAP_CACHE_TTL = 60


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard_bootstrap_view(request, workspace_id):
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

    version = dashboard_cache_version(workspace_id)
    cache_key = (
        f"dashboard:bootstrap:{workspace_id}:v{version}:{start}:{end}:{event_id_param}"
    )
    payload = get_or_set(
        cache_key,
        DASHBOARD_BOOTSTRAP_CACHE_TTL,
        lambda: build_bootstrap_payload(workspace_id, start, end, event_id_param),
    )

    return Response(payload, status=status.HTTP_200_OK)
