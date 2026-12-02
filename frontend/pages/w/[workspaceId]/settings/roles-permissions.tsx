import { useState, type ReactElement } from "react";
import useSWR, { mutate } from "swr";
import toast from "react-hot-toast";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { RoleTable } from "@/components/settings/permissions/RoleTable";
import { RoleEditorDrawer } from "@/components/settings/permissions/RoleEditorDrawer";
import { TooltipProvider } from "@/components/ui/tooltip";

export default function PermissionsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const rolesKey = workspaceId ? `/v1/${workspaceId}/roles/` : null;
  const templateKey = workspaceId
    ? `/v1/${workspaceId}/roles/permissions-template/`
    : null;

  const { data: rolesData, isLoading: rolesLoading } = useSWR(rolesKey, () =>
    apiClient.getRoles(workspaceId),
  );
  const { data: templateData, isLoading: templateLoading } = useSWR(
    templateKey,
    () => apiClient.getRolePermissionsTemplate(workspaceId),
  );

  const [listSearch, setListSearch] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"create" | "edit">("create");
  const [editingRole, setEditingRole] = useState<any | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [roleToDelete, setRoleToDelete] = useState<any | null>(null);
  const [deleteAcknowledged, setDeleteAcknowledged] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const roles: any[] = rolesData?.results || [];
  const isLoading = rolesLoading || templateLoading;

  const openCreate = () => {
    setEditingRole(null);
    setDrawerMode("create");
    setDrawerOpen(true);
  };

  const openRole = (role: any) => {
    setEditingRole(role);
    setDrawerMode("edit");
    setDrawerOpen(true);
  };

  const openDelete = (role: any) => {
    setRoleToDelete(role);
    setDeleteAcknowledged(false);
    setDeleteDialogOpen(true);
  };

  const handleDeleteDialogOpenChange = (open: boolean) => {
    setDeleteDialogOpen(open);
    if (!open) {
      setRoleToDelete(null);
      setDeleteAcknowledged(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!roleToDelete || !workspaceId || !deleteAcknowledged) return;
    setIsDeleting(true);
    try {
      await apiClient.fetch(
        `/v1/${workspaceId}/roles/${roleToDelete.role_id}/`,
        { method: "DELETE" },
      );
      toast.success("Role deleted");
      mutate(rolesKey);
      handleDeleteDialogOpenChange(false);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to delete role";
      toast.error(message);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <SettingsLayout activeSection="/settings/roles-permissions">
      <TooltipProvider delayDuration={200}>
        <RoleTable
          roles={roles}
          isLoading={isLoading}
          onOpenRole={openRole}
          onDelete={openDelete}
          onCreate={openCreate}
          workspaceId={workspaceId}
          listSearch={listSearch}
          onSearchChange={setListSearch}
        />

        <RoleEditorDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          role={editingRole}
          templateData={templateData}
          workspaceId={workspaceId}
          rolesKey={rolesKey}
          mode={drawerMode}
        />

        <Dialog open={deleteDialogOpen} onOpenChange={handleDeleteDialogOpenChange}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete role?</DialogTitle>
              <DialogDescription>
                {roleToDelete ? (
                  <>
                    <strong className="text-gray-900">{roleToDelete.name}</strong>{" "}
                    will be permanently removed.
                  </>
                ) : null}
              </DialogDescription>
            </DialogHeader>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 bg-gray-50/80 p-4">
              <Checkbox
                checked={deleteAcknowledged}
                onCheckedChange={(v) => setDeleteAcknowledged(v === true)}
                className="mt-0.5"
              />
              <span className="text-sm leading-snug text-gray-700">
                I understand members assigned only to this role may lose access
                until they are given another role.
              </span>
            </label>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-lg"
                onClick={() => handleDeleteDialogOpenChange(false)}
                disabled={isDeleting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="h-9 rounded-lg"
                onClick={handleDeleteConfirm}
                disabled={isDeleting || !deleteAcknowledged}
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Deleting…
                  </>
                ) : (
                  "Delete role"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </TooltipProvider>
    </SettingsLayout>
  );
}

PermissionsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
