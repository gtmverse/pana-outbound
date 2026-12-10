from rest_framework import viewsets, permissions
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from apps.roles.models import Role
from apps.workspaces.models import WorkspaceMembership, Workspace
from .serializers import RoleSerializer
from apps.roles.permissions_defaults import (
    ROLE_DESCRIPTIONS,
    ROLES,
    get_default_permissions_for_role,
    get_permission_template,
)
from common.mixins import WorkspaceMemberMixin


class RoleViewSet(WorkspaceMemberMixin, viewsets.ModelViewSet):
    DEFAULT_ROLE_NAMES = list(ROLES)
    SIMPLE_MODULES = ['event', 'lead', 'demo']
    SIMPLE_ACTIONS = ['read', 'create', 'edit', 'delete']
    EVENT_SCOPED_SUBMODULES = ['leads', 'tasks', 'assets']

    serializer_class = RoleSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Filter roles by workspace_id from URL."""
        workspace_id = self.kwargs.get('workspace_id')
        # Only the three fixed roles (admin, member, viewer) are offered.
        return Role.objects.filter(
            workspace_id=workspace_id,
            is_active=True,
            name__in=self.DEFAULT_ROLE_NAMES,
        ).select_related('workspace', 'created_by')

    def get_serializer_context(self):
        context = super().get_serializer_context()

        workspace_id = self.kwargs.get('workspace_id')

        workspace = Workspace.objects.filter(
            id=workspace_id
        ).first()

        context['workspace'] = workspace

        return context

    def _get_membership(self):
        workspace_id = self.kwargs.get('workspace_id')
        membership = WorkspaceMembership.objects.filter(
            user=self.request.user,
            workspace_id=workspace_id,
            is_active=True
        ).first()
        if not membership:
            raise ValidationError("You are not a member of this workspace")
        return membership

    def _require_admin(self):
        membership = self._get_membership()
        if membership.role != 'admin':
            raise ValidationError("Only workspace admins can manage role permissions")
        return membership

    def list(self, request, *args, **kwargs):
        membership = self._get_membership()
        self._bootstrap_default_roles(membership)
        for role in self.get_queryset():
            if role.is_system_role:
                defaults = get_default_permissions_for_role(role.name)
                description = ROLE_DESCRIPTIONS.get(role.name, role.description)
                if role.permissions != defaults or role.description != description:
                    role.permissions = defaults
                    role.description = description
                    role.save(update_fields=['permissions', 'description', 'updated_at'])
            elif self._needs_default_backfill(role.permissions):
                role.permissions = get_default_permissions_for_role(role.name)
                role.save(update_fields=['permissions', 'updated_at'])
        return super().list(request, *args, **kwargs)

    def _needs_default_backfill(self, permissions):
        """
        Backfill when permissions are empty OR not in the simplified
        {read, create, edit, delete} schema.
        """
        if not isinstance(permissions, dict) or len(permissions.keys()) == 0:
            return True

        # Top-level modules must exist with all 4 generic actions.
        for module in self.SIMPLE_MODULES:
            mod_data = permissions.get(module)
            if not isinstance(mod_data, dict):
                return True
            for action in self.SIMPLE_ACTIONS:
                if action not in mod_data or not isinstance(mod_data.get(action), bool):
                    return True

        # Event-scoped submodules must also follow the same 4-action schema.
        event_scoped = permissions.get('event_scoped')
        if not isinstance(event_scoped, dict):
            return True

        for submodule in self.EVENT_SCOPED_SUBMODULES:
            sub_data = event_scoped.get(submodule)
            if not isinstance(sub_data, dict):
                return True
            for action in self.SIMPLE_ACTIONS:
                if action not in sub_data or not isinstance(sub_data.get(action), bool):
                    return True

        return False

    def _bootstrap_default_roles(self, membership):
        workspace_id = self.kwargs.get('workspace_id')
        # Create whichever system roles are missing. Checking "any role exists"
        # left workspaces without an admin role once a custom role was added,
        # which hid every module from admins in the UI.
        existing = set(
            Role.objects.filter(workspace_id=workspace_id, name__in=self.DEFAULT_ROLE_NAMES)
            .values_list('name', flat=True)
        )
        missing = [name for name in self.DEFAULT_ROLE_NAMES if name not in existing]
        # Retire the old event-era roles; members holding them were migrated.
        Role.objects.filter(workspace_id=workspace_id, is_active=True).exclude(
            name__in=self.DEFAULT_ROLE_NAMES
        ).update(is_active=False)
        if not missing:
            return

        workspace = Workspace.objects.filter(id=workspace_id).first()
        if not workspace:
            return

        creator = self.request.user if membership.role == 'admin' else None
        for role_name in missing:
            Role.objects.create(
                name=role_name,
                description=ROLE_DESCRIPTIONS[role_name],
                workspace=workspace,
                created_by=creator,
                permissions=get_default_permissions_for_role(role_name),
                is_system_role=True,
                is_active=True,
            )

    def retrieve(self, request, *args, **kwargs):
        self._get_membership()
        return super().retrieve(request, *args, **kwargs)

    def perform_create(self, serializer):
        """Set workspace from URL parameter."""
        workspace_id = self.kwargs.get('workspace_id')
        from apps.workspaces.models import Workspace
        from django.shortcuts import get_object_or_404
        workspace = get_object_or_404(Workspace, id=workspace_id)

        self._require_admin()
        raise ValidationError("Roles are fixed: Admin, Member and Viewer.")

    def perform_update(self, serializer):
        self._require_admin()
        raise ValidationError("Roles are fixed: Admin, Member and Viewer.")

    def perform_destroy(self, instance):
        """Prevent deletion of system roles."""
        self._require_admin()
        if instance.is_system_role:
            raise ValidationError("Cannot delete system roles")
        instance.delete()

    @action(detail=False, methods=['get'], url_path='permissions-template')
    def permissions_template(self, request, workspace_id=None):
        self._get_membership()
        return Response(get_permission_template())

    @action(detail=True, methods=['patch'], url_path='permissions')
    def update_permissions(self, request, workspace_id=None, pk=None):
        self._require_admin()
        role = self.get_object()
        raise ValidationError("Roles are fixed: Admin, Member and Viewer.")
        payload = request.data.get('permissions')
        if not isinstance(payload, dict):
            raise ValidationError("permissions must be a JSON object")
        role.permissions = payload
        role.save(update_fields=['permissions', 'updated_at'])
        return Response(RoleSerializer(role).data)

    @action(detail=False, methods=['post'], url_path='backfill-defaults')
    def backfill_defaults(self, request, workspace_id=None):
        self._require_admin()
        queryset = self.get_queryset()
        updated = 0
        for role in queryset:
            if role.is_system_role or self._needs_default_backfill(role.permissions):
                role.permissions = get_default_permissions_for_role(role.name)
                role.save(update_fields=['permissions', 'updated_at'])
                updated += 1
        return Response({'updated_roles': updated})

