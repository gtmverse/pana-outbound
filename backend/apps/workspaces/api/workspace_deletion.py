from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import Workspace
from apps.workspaces.services.workspace_deletion import (
    build_workspace_deletion_eligibility,
    schedule_workspace_deletion,
)
from common.decorators import safe_ratelimit


def _get_workspace_or_404(workspace_id):
    return get_object_or_404(Workspace, id=workspace_id)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def workspace_deletion_eligibility_view(request, workspace_id):
    workspace = _get_workspace_or_404(workspace_id)
    return Response(build_workspace_deletion_eligibility(workspace, user=request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@safe_ratelimit(key='ip', rate='5/m', method='POST')
def workspace_deletion_confirm_view(request, workspace_id):
    workspace = _get_workspace_or_404(workspace_id)

    eligibility = build_workspace_deletion_eligibility(workspace, user=request.user)
    if not eligibility['eligible']:
        return Response(
            {'error': 'Workspace deletion is blocked.', 'blockers': eligibility['blockers']},
            status=status.HTTP_400_BAD_REQUEST,
        )

    confirmation = (request.data.get('confirmation') or '').strip()
    if confirmation != (workspace.name or '').strip():
        return Response(
            {'error': 'Confirmation must match the workspace name exactly.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        result = schedule_workspace_deletion(workspace=workspace, requested_by=request.user)
    except PermissionError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    return Response(result, status=status.HTTP_200_OK)
