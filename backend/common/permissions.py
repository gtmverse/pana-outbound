"""Custom permissions for accounts app."""
from rest_framework import permissions
from apps.workspaces.models import WorkspaceMembership


def _workspace_id_from_request(request, view):
    """Resolve workspace id from URL kwargs, then body/query fallbacks."""
    if view is not None:
        workspace_id = view.kwargs.get("workspace_id")
        if workspace_id:
            return workspace_id
    workspace_id = request.data.get("workspace_id") or request.query_params.get("workspace_id")
    return workspace_id


class IsWorkspaceMember(permissions.BasePermission):
    """Check if user is a member of the workspace."""

    def has_permission(self, request, view):
        workspace_id = _workspace_id_from_request(request, view)
        if not workspace_id:
            return False

        return WorkspaceMembership.objects.filter(
            user=request.user,
            workspace_id=workspace_id,
            is_active=True
        ).exists()


class IsWorkspaceAdmin(permissions.BasePermission):
    """Check if user is an admin of the workspace."""

    def has_permission(self, request, view):
        workspace_id = _workspace_id_from_request(request, view)
        if not workspace_id:
            return False

        return WorkspaceMembership.objects.filter(
            user=request.user,
            workspace_id=workspace_id,
            role='admin',
            is_active=True
        ).exists()


class IsWorkspaceAdminOrEventManager(permissions.BasePermission):
    """Check if user is admin or event manager."""

    def has_permission(self, request, view):
        workspace_id = _workspace_id_from_request(request, view)
        if not workspace_id:
            return False

        return WorkspaceMembership.objects.filter(
            user=request.user,
            workspace_id=workspace_id,
            role__in=['admin', 'event_manager'],
            is_active=True
        ).exists()

