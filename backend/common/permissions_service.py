"""
Backend RBAC — resolve Role.permissions for workspace members.

Policy (Option A): every member including admin is checked against Role.permissions
(stored on Role row or ROLE_PRESETS fallback). Django is_superuser bypasses all checks.
"""

from __future__ import annotations

from rest_framework.exceptions import PermissionDenied

from apps.roles.models import Role
from apps.roles.permissions_defaults import get_default_permissions_for_role
from apps.workspaces.models import WorkspaceMembership

VALID_ACTIONS = frozenset({'read', 'create', 'edit', 'delete'})


def get_membership(user, workspace_id) -> WorkspaceMembership | None:
    if not user or not getattr(user, 'is_authenticated', False):
        return None
    return WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=user,
        is_active=True,
    ).first()


def get_role_permissions(membership: WorkspaceMembership | None) -> dict:
    """Load Role.permissions JSON for membership.role in the workspace.

    System roles always use ROLE_PRESETS so preset updates apply without
    requiring a per-workspace backfill.
    """
    if not membership:
        return {}
    role = Role.objects.filter(
        workspace_id=membership.workspace_id,
        name__iexact=membership.role,
        is_active=True,
    ).first()
    if role and role.is_system_role:
        return get_default_permissions_for_role(role.name)
    if role and role.permissions:
        return role.permissions
    return get_default_permissions_for_role(membership.role)


def _is_allowed(module_perms: dict | None, action: str) -> bool:
    if action not in VALID_ACTIONS:
        return False
    return (module_perms or {}).get(action) is True


def check_permission(user, workspace_id, module: str, action: str) -> bool:
    """Global module permission (lead, expense, event, …)."""
    if getattr(user, 'is_superuser', False):
        return True
    membership = get_membership(user, workspace_id)
    if not membership:
        return False
    perms = get_role_permissions(membership)
    return _is_allowed(perms.get(module), action)


def check_scoped_permission(user, workspace_id, scope_module: str, action: str) -> bool:
    """Event-scoped permission (event_scoped.leads, event_scoped.expenses, …)."""
    if getattr(user, 'is_superuser', False):
        return True
    membership = get_membership(user, workspace_id)
    if not membership:
        return False
    perms = get_role_permissions(membership)
    event_scoped = perms.get('event_scoped') or {}
    return _is_allowed(event_scoped.get(scope_module), action)


def require_permission(user, workspace_id, module: str, action: str) -> None:
    if not check_permission(user, workspace_id, module, action):
        raise PermissionDenied('You do not have permission to perform this action.')


def require_scoped_permission(user, workspace_id, scope_module: str, action: str) -> None:
    if not check_scoped_permission(user, workspace_id, scope_module, action):
        raise PermissionDenied('You do not have permission to perform this action.')


def require_permission_for_workspace(user, workspace, module: str, action: str) -> None:
    """Convenience wrapper when a Workspace instance is already resolved."""
    require_permission(user, str(workspace.id), module, action)
