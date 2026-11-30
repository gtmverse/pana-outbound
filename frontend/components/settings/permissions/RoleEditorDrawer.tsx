// @ts-nocheck
import { useEffect, useMemo, useState, useCallback } from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { Sheet, SheetPortal, SheetOverlay } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Loader2, X } from "lucide-react";
import { mutate } from "swr";
import toast from "react-hot-toast";
import { cn } from "@/lib/utils";
import { apiClient } from "@/lib/apiClient";
import { setByPath, applyToSubtree, mergeWithTemplate } from "./helpers";
import { PermissionCategoryNav } from "./PermissionCategoryNav";
import { PermissionContentPane } from "./PermissionContentPane";
import { FieldLabel } from "@/components/settings/settings-entity-ui";
import { Button } from "@/components/ui/button";

interface RoleEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  role: any | null;
  templateData: Record<string, any> | null;
  workspaceId: string;
  rolesKey: string;
  mode: "create" | "edit";
}

function formatRoleName(roleName: string) {
  return String(roleName || "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function RoleEditorDrawer({
  open,
  onClose,
  role,
  templateData,
  workspaceId,
  rolesKey,
  mode,
}: RoleEditorDrawerProps) {
  const readOnly = mode === "edit" && Boolean(role?.is_system_role);
  const [activeCategory, setActiveCategory] = useState("event");
  const [draftName, setDraftName] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftPermissions, setDraftPermissions] = useState<Record<string, any>>(
    {},
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftName(role?.name || "");
      setDraftDescription(role?.description || "");
      const base =
        templateData && Object.keys(templateData).length > 0
          ? mergeWithTemplate(templateData, role?.permissions || {})
          : JSON.parse(JSON.stringify(role?.permissions || {}));
      setDraftPermissions(base);
      setActiveCategory("event");
    }
  }, [open, role?.role_id, templateData]);

  const hasUnsavedChanges = useMemo(() => {
    if (mode === "create") return draftName.trim().length > 0;
    return (
      draftName !== (role?.name || "") ||
      draftDescription !== (role?.description || "") ||
      JSON.stringify(draftPermissions) !==
        JSON.stringify(role?.permissions || {})
    );
  }, [draftName, draftDescription, draftPermissions, role, mode]);

  const handleToggle = useCallback((key: string, val: boolean) => {
    setDraftPermissions((prev) => {
      const next = JSON.parse(JSON.stringify(prev));
      setByPath(next, key, val);
      return next;
    });
  }, []);

  const handleFullAccess = useCallback(
    (subtreePrefix: string, val: boolean) => {
      setDraftPermissions((prev) => {
        const next = JSON.parse(JSON.stringify(prev));
        applyToSubtree(next, subtreePrefix, val);
        return next;
      });
    },
    [],
  );

  const handleSave = async () => {
    if (readOnly) return;
    if (!workspaceId || !draftName.trim()) return;
    setIsSaving(true);
    try {
      const payload = {
        name: draftName.trim(),
        description: draftDescription.trim(),
        permissions: draftPermissions,
      };
      if (mode === "create") {
        await apiClient.fetch(`/v1/${workspaceId}/roles/`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Role created");
      } else {
        await apiClient.fetch(`/v1/${workspaceId}/roles/${role.role_id}/`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        toast.success("Role updated");
      }
      mutate(rolesKey);
      onClose();
    } catch (err: any) {
      const message =
        err?.data?.name?.[0] ||
        err?.message ||
        "Failed to save role";

      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const drawerTitle =
    mode === "create"
      ? "Create role"
      : readOnly
        ? formatRoleName(draftName)
        : "Edit role";

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetPortal>
        <SheetOverlay />
        <SheetPrimitive.Content
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex h-full w-full max-w-4xl flex-col border-l border-gray-200 bg-white shadow-xl",
            "transition ease-in-out data-[state=open]:animate-in data-[state=closed]:animate-out",
            "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right",
          )}
        >
          <div className="shrink-0 space-y-4 border-b border-gray-200 px-6 py-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-gray-900">
                  {drawerTitle}
                </h2>
                {readOnly && draftDescription ? (
                  <p className="mt-1 text-sm text-gray-600">{draftDescription}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!readOnly ? (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <FieldLabel htmlFor="role-name">Name</FieldLabel>
                  <Input
                    id="role-name"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Role name"
                    className="h-9 rounded-lg border-gray-200"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="role-description">Description</FieldLabel>
                  <Input
                    id="role-description"
                    value={draftDescription}
                    onChange={(e) => setDraftDescription(e.target.value)}
                    placeholder="Optional"
                    className="h-9 rounded-lg border-gray-200"
                  />
                </div>
              </div>
            ) : null}
          </div>

          {readOnly ? (
            <div className="shrink-0 border-b border-gray-200 bg-gray-50 px-6 py-3 text-sm text-gray-600">
              Built-in role — permissions are read-only. Create a custom role to
              change access levels.
            </div>
          ) : null}

          <div className="flex min-h-0 flex-1 overflow-hidden">
            <PermissionCategoryNav
              activeKey={activeCategory}
              onSelect={setActiveCategory}
            />
            <PermissionContentPane
              activeKey={activeCategory}
              templateData={templateData || {}}
              draft={draftPermissions}
              onToggle={handleToggle}
              onFullAccess={handleFullAccess}
              readOnly={readOnly}
            />
          </div>

          <div className="flex shrink-0 justify-end gap-2 border-t border-gray-200 bg-gray-50/60 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              className="h-9 rounded-lg px-4 text-sm"
              onClick={onClose}
              disabled={isSaving}
            >
              {readOnly ? "Close" : "Cancel"}
            </Button>
            {!readOnly ? (
              <Button
                type="button"
                className="h-9 rounded-lg px-4 text-sm"
                onClick={handleSave}
                disabled={isSaving || !draftName.trim() || !hasUnsavedChanges}
              >
                {isSaving ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving…
                  </>
                ) : mode === "create" ? (
                  "Create role"
                ) : (
                  "Save"
                )}
              </Button>
            ) : null}
          </div>
        </SheetPrimitive.Content>
      </SheetPortal>
    </Sheet>
  );
}
