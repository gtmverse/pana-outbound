// event-management/frontend/lib/permissions.ts

import useSWR from "swr";
import apiClient from "./apiClient";

export type PermissionAction = "create" | "read" | "edit" | "delete";

export type PermissionModule =
  | "event"
  | "lead"
  | "demo"
  | "expense"
  | "budget";

export type EventScopedModule = "leads" | "expenses" | "tasks" | "assets";

export type ScopedPermissions = {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
};

/** Maps module list/report routes to Role.permissions module keys. */
export const MODULE_REPORT_PERMISSION: Record<string, PermissionModule> = {
  "/w/[workspaceId]/demo-bookings": "demo",
  "/w/[workspaceId]/leads": "lead",
  "/w/[workspaceId]/expenses": "expense",
  "/w/[workspaceId]/expenses/budgets": "budget",
};

export function isWorkspaceOwner(userData: unknown): boolean {
  const data = userData as {
    user?: { id?: string | number };
    active_workspace?: { owner?: string | number };
  } | null;
  return (
    data?.user?.id != null &&
    data?.active_workspace?.owner != null &&
    String(data.user.id) === String(data.active_workspace.owner)
  );
}

export function usePermissions(workspaceId: string | undefined) {
  const { data: userData, isLoading: userLoading } = useSWR(
    "user-profile",
    () => apiClient.getMe(),
  );

  const rolesKey = workspaceId ? `/v1/${workspaceId}/roles/` : null;

  const { data: rolesData, isLoading: rolesLoading } = useSWR(
    rolesKey,
    () => apiClient.getRoles(workspaceId),
  );

  const roleName = userData?.permissions?.workspace_role as string | undefined;
  const isWorkspaceAdmin = userData?.permissions?.is_workspace_admin === true;
  const userIsWorkspaceOwner = isWorkspaceOwner(userData);

  // The profile carries the resolved permissions for the active workspace.
  const permissions =
    userData?.permissions?.modules ??
    (userData && rolesData?.results
      ? rolesData.results.find((r: { name?: string }) => r.name === roleName)
          ?.permissions
      : {});

  const isLoading =
    userLoading || (Boolean(workspaceId) && rolesLoading && !rolesData);

  const can = (module: string, action: PermissionAction) =>
    permissions?.[module]?.[action] === true;

  const canScoped = (
    scope: string,
    module: string,
    action: PermissionAction,
  ) => permissions?.[scope]?.[module]?.[action] === true;

  const canCreate = (module: string) => can(module, "create");
  const canEdit = (module: string) => can(module, "edit");
  const canDelete = (module: string) => can(module, "delete");
  const canView = (module: string) => can(module, "read");

  const canScopedCreate = (scope: string, module: string) =>
    canScoped(scope, module, "create");
  const canScopedEdit = (scope: string, module: string) =>
    canScoped(scope, module, "edit");
  const canScopedDelete = (scope: string, module: string) =>
    canScoped(scope, module, "delete");
  const canScopedView = (scope: string, module: string) =>
    canScoped(scope, module, "read");

  const buildScopedPermissions = (module: EventScopedModule): ScopedPermissions => ({
    canView: canScopedView("event_scoped", module),
    canCreate: canScopedCreate("event_scoped", module),
    canEdit: canScopedEdit("event_scoped", module),
    canDelete: canScopedDelete("event_scoped", module),
  });

  const canManageEventContent = canEdit("event") || canCreate("event");

  return {
    permissions,
    roleName,
    isLoading,
    isWorkspaceAdmin,
    isWorkspaceOwner: userIsWorkspaceOwner,
    canManageEventContent,
    can,
    canCreate,
    canEdit,
    canDelete,
    canView,
    canScopedCreate,
    canScopedEdit,
    canScopedDelete,
    canScopedView,
    buildScopedPermissions,
  };
}

/** Workspace admin settings (custom fields, lead statuses, domains, developers). */
export function useWorkspaceAdminSettingsAccess(
  userData: unknown,
  workspaceId?: string | undefined,
) {
  const {
    isWorkspaceAdmin,
    isWorkspaceOwner: hookIsWorkspaceOwner,
    isLoading,
  } = usePermissions(workspaceId);
  const adminFromProfile =
    (userData as { permissions?: { is_workspace_admin?: boolean } } | null)
      ?.permissions?.is_workspace_admin === true;
  const ownerFromProfile = isWorkspaceOwner(userData);

  return {
    canManage:
      adminFromProfile ||
      ownerFromProfile ||
      isWorkspaceAdmin ||
      hookIsWorkspaceOwner,
    isLoading,
  };
}

/** Outbound permission areas (backend apps/roles/permissions_defaults.AREAS). */
export type OutboundArea =
  | "segments"
  | "prospects"
  | "replies"
  | "meetings"
  | "agent"
  | "mailboxes"
  | "billing"
  | "members";

export type WorkspaceRole = "admin" | "member" | "viewer";

/**
 * What the signed-in user may do in the active workspace.
 * `can(area)` asks for edit access; pass an action for anything else.
 * Hides actions only: the backend enforces every permission regardless.
 */
export function useAccess() {
  const { data } = useSWR("user-profile", () => apiClient.getMe());
  const perms = data?.permissions as
    | { modules?: Record<string, Record<string, boolean>>; workspace_role?: string; is_superuser?: boolean }
    | undefined;
  const role = (perms?.workspace_role ?? null) as WorkspaceRole | null;
  const can = (area: OutboundArea, action: PermissionAction = "edit") => {
    if (perms?.is_superuser) return true;
    return perms?.modules?.[area]?.[action] === true;
  };
  return {
    role,
    can,
    loaded: Boolean(perms),
    isAdmin: role === "admin",
    isViewer: role === "viewer",
  };
}
