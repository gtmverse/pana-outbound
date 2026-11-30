"""Workspace-scoped integration sync status."""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.integrations.api.platform.connections import _require_workspace_member
from apps.integrations.services.crm_sync.engine import list_workspace_active_sync_runs


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def workspace_active_sync_runs(request, workspace_id):
    """GET /api/v1/{workspace_id}/integrations/sync-runs/active/"""
    denied = _require_workspace_member(request, workspace_id)
    if denied:
        return denied
    runs = list_workspace_active_sync_runs(workspace_id)
    return Response({'results': runs, 'count': len(runs)})
