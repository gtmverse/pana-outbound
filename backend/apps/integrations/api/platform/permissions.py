"""Workspace access checks for integrations platform API."""

from rest_framework.response import Response

from apps.workspaces.models import WorkspaceMembership


def require_workspace_member(request, workspace_id):
    if not WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).exists():
        return Response({'error': 'Not a member of this workspace'}, status=403)
    return None


def require_workspace_admin(request, workspace_id):
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()
    if not membership:
        return Response({'error': 'Not a member of this workspace'}, status=403)
    if membership.role != 'admin':
        return Response(
            {'error': 'Only workspace admins can manage integrations.'},
            status=403,
        )
    return None


def require_connection_access(request, connection):
    membership = WorkspaceMembership.objects.filter(
        workspace_id=connection.workspace_id,
        user=request.user,
        is_active=True,
    ).first()
    if not membership:
        return Response({'error': 'Not a member of this workspace'}, status=403)
    if membership.role != 'admin':
        return Response(
            {'error': 'Only workspace admins can manage integrations.'},
            status=403,
        )
    return None
