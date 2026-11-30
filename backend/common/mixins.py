"""Shared DRF mixins for workspace-scoped API views."""
from apps.workspaces.models import Workspace, WorkspaceMembership
from rest_framework.exceptions import NotFound, PermissionDenied

from common.permissions_service import require_permission, require_scoped_permission


class WorkspaceMemberMixin:
    """Require an active workspace membership for views under /api/v1/<workspace_id>/."""

    def get_workspace_id(self):
        return self.kwargs.get("workspace_id")

    def check_workspace_membership(self, request):
        workspace_id = self.get_workspace_id()
        if not workspace_id:
            raise NotFound()
        if not request.user or not request.user.is_authenticated:
            raise PermissionDenied()
        if not WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        ).exists():
            raise PermissionDenied("You do not have access to this workspace.")
        return workspace_id

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        workspace_id = self.check_workspace_membership(request)

        workspace = Workspace.objects.filter(id=workspace_id).first()
        if workspace and workspace.deletion_scheduled_at:
            raise PermissionDenied({
                'code': 'WORKSPACE_SCHEDULED_FOR_DELETION',
                'deletion_date': workspace.deletion_scheduled_at.isoformat(),
                'message': (
                    'This workspace is scheduled for deletion. '
                    'Contact support to recover it.'
                ),
            })


class WorkspaceModulePermissionMixin(WorkspaceMemberMixin):
    """
    Enforce Role.permissions after workspace membership check.

    Set permission_module ('lead', 'expense', …) for global modules, or
    permission_scope_module ('leads', 'expenses', …) for event_scoped.* keys.
    Override get_required_permission_action() for non-standard HTTP/action maps.
    """

    permission_module: str | None = None
    permission_scope_module: str | None = None

    VIEWSET_ACTION_PERMISSIONS = {
        'list': 'read',
        'retrieve': 'read',
        'create': 'create',
        'update': 'edit',
        'partial_update': 'edit',
        'destroy': 'delete',
    }

    EXTRA_VIEWSET_ACTION_PERMISSIONS = {
        'approve': 'edit',
        'reject': 'edit',
        'activity_log': 'read',
        'field_choices': 'read',
        'summary': 'read',
        'workspace_summary': 'read',
        'linked_event_ids': 'read',
        'bulk_delete': 'delete',
        'bulk_update': 'edit',
    }

    HTTP_METHOD_PERMISSIONS = {
        'GET': 'read',
        'HEAD': 'read',
        'OPTIONS': 'read',
        'POST': 'create',
        'PUT': 'edit',
        'PATCH': 'edit',
        'DELETE': 'delete',
    }

    def get_required_permission_action(self) -> str:
        view_action = getattr(self, 'action', None)
        if view_action is not None:
            custom = getattr(self, 'viewset_action_permissions', None) or {}
            if view_action in custom:
                return custom[view_action]
            if view_action in self.EXTRA_VIEWSET_ACTION_PERMISSIONS:
                return self.EXTRA_VIEWSET_ACTION_PERMISSIONS[view_action]
            return self.VIEWSET_ACTION_PERMISSIONS.get(view_action, 'read')
        return self.HTTP_METHOD_PERMISSIONS.get(self.request.method, 'read')

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if not self.permission_module and not self.permission_scope_module:
            return
        workspace_id = self.get_workspace_id()
        action = self.get_required_permission_action()
        if self.permission_scope_module:
            require_scoped_permission(
                request.user,
                workspace_id,
                self.permission_scope_module,
                action,
            )
        else:
            require_permission(
                request.user,
                workspace_id,
                self.permission_module,
                action,
            )


class EventContentPermissionMixin(WorkspaceModulePermissionMixin):
    """Forms, landing pages, and similar event marketing content."""

    permission_module = 'event'


class WorkspaceAdminMixin(WorkspaceMemberMixin):
    """Require workspace admin role (developer settings, billing-adjacent APIs)."""

    admin_roles = ('admin',)

    def _require_admin(self):
        workspace_id = self.get_workspace_id()
        membership = WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=self.request.user,
            is_active=True,
        ).first()
        if not membership:
            raise PermissionDenied('You do not have access to this workspace.')
        workspace = Workspace.objects.filter(id=workspace_id).only('owner_id').first()
        is_owner = bool(workspace and workspace.owner_id == self.request.user.id)
        if membership.role not in self.admin_roles and not is_owner:
            raise PermissionDenied('Only workspace admins can perform this action.')
        return membership

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        self._require_admin()


class WorkspaceAdminWriteMixin(WorkspaceMemberMixin):
    """All members may read; only workspace admins may mutate."""

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method in ('GET', 'HEAD', 'OPTIONS'):
            return
        workspace_id = self.get_workspace_id()
        membership = WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        ).first()
        if not membership:
            raise PermissionDenied('You do not have access to this workspace.')
        workspace = Workspace.objects.filter(id=workspace_id).only('owner_id').first()
        is_owner = bool(workspace and workspace.owner_id == request.user.id)
        if membership.role != 'admin' and not is_owner:
            raise PermissionDenied('Only workspace admins can modify workspace settings.')
