// @ts-nocheck
import { InlineLoader } from "@/components/ui/loader";
import { UserAvatar } from "@/components/ui/user-avatar";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import {
  SettingsEntityPageHeader,
  SettingsEntitySearch,
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsPrimaryButton,
  formatSettingsDateTime,
  useCanManageSettings,
} from "@/components/settings/settings-entity-ui";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";
import useSWR from "swr";
import { apiClient } from "@/lib/apiClient";

interface RoleTableProps {
  roles: any[];
  isLoading: boolean;
  onOpenRole: (role: any) => void;
  onDelete: (role: any) => void;
  onCreate: () => void;
  workspaceId?: string;
  listSearch: string;
  onSearchChange: (value: string) => void;
}

export function formatRoleName(roleName: string) {
  return String(roleName || "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function RoleInitialAvatar({ name, isSystemRole }) {
  const label = formatRoleName(name) || "Role";
  const initial = label.charAt(0).toUpperCase();
  return (
    <span
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold",
        isSystemRole
          ? "bg-blue-50 text-blue-700 ring-1 ring-blue-100"
          : "bg-gray-100 text-gray-700 ring-1 ring-gray-200/80",
      )}
      aria-hidden
    >
      {initial}
    </span>
  );
}

export function RoleTable({
  roles,
  isLoading,
  onOpenRole,
  onDelete,
  onCreate,
  workspaceId,
  listSearch,
  onSearchChange,
}: RoleTableProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const canManage = useCanManageSettings(userData);

  const filteredRoles = listSearch.trim()
    ? roles.filter((role) => {
        const haystack = [
          role.name,
          role.description,
          role.created_by_name,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(listSearch.trim().toLowerCase());
      })
    : roles;

  const colSpan = canManage ? 6 : 5;

  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <SettingsEntityPageHeader
        title="Roles & permissions"
        subtitle="Manage role-based access for your workspace."
        canManage={canManage}
        action={
          <SettingsPrimaryButton onClick={onCreate} disabled={!workspaceId}>
            Create role
          </SettingsPrimaryButton>
        }
      />

      <SettingsEntitySearch
        value={listSearch}
        onChange={onSearchChange}
        placeholder="Search roles…"
      />

      {isLoading ? (
        <div className="flex h-40 items-center justify-center gap-2 text-sm text-gray-500">
          <InlineLoader />
          <span>Loading roles…</span>
        </div>
      ) : roles.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-200 py-16 text-center">
          <p className="text-sm text-gray-500">
            No roles yet. Create your first role to configure permissions.
          </p>
          {canManage ? (
            <div className="mt-4">
              <SettingsPrimaryButton onClick={onCreate}>
                Create role
              </SettingsPrimaryButton>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead>Role</SettingsEntityTableHead>
                <SettingsEntityTableHead>Description</SettingsEntityTableHead>
                <SettingsEntityTableHead>Type</SettingsEntityTableHead>
                <SettingsEntityTableHead>Created by</SettingsEntityTableHead>
                <SettingsEntityTableHead>Created</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="w-[5.5rem] text-right">
                    <span className="sr-only">Actions</span>
                  </SettingsEntityTableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRoles.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No roles match your search.
                </SettingsEntityEmptyRow>
              ) : null}
              {filteredRoles.map((role) => (
                <TableRow
                  key={role.role_id}
                  className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                >
                  <SettingsEntityTableCell>
                    <div className="flex items-center gap-3">
                      <RoleInitialAvatar
                        name={role.name}
                        isSystemRole={role.is_system_role}
                      />
                      <span className="font-medium text-gray-900">
                        {formatRoleName(role.name)}
                      </span>
                    </div>
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="max-w-xs">
                    {role.description || "—"}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <span
                      className={cn(
                        "inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide",
                        role.is_system_role
                          ? "bg-gray-100 text-gray-600"
                          : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100",
                      )}
                    >
                      {role.is_system_role ? "System" : "Custom"}
                    </span>
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {role.created_by_name ? (
                      <div className="flex items-center gap-2">
                        <UserAvatar
                          name={role.created_by_name}
                          email={role.created_by_email}
                          src={role.created_by_avatar}
                          size="sm"
                        />
                        <span className="truncate text-sm text-gray-700">
                          {role.created_by_name}
                        </span>
                      </div>
                    ) : (
                      "—"
                    )}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="tabular-nums">
                    {formatSettingsDateTime(role.created_at)}
                  </SettingsEntityTableCell>
                  {canManage ? (
                    <SettingsEntityTableCell className="w-[5.5rem] text-right">
                      <SettingsTableRowActions
                        onEdit={() => onOpenRole(role)}
                        onDelete={
                          role.is_system_role
                            ? () =>
                                toast.error("System roles can't be deleted")
                            : () => onDelete(role)
                        }
                        editLabel={role.is_system_role ? "View" : "Edit"}
                        deleteLabel="Delete"
                      />
                    </SettingsEntityTableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </SettingsEntityTableShell>
        </>
      )}
    </div>
  );
}
