// @ts-nocheck
import { useState } from "react";
import useSWR, { mutate } from "swr";
import { Loader2, Type, Layers } from "lucide-react";
import { InlineLoader } from "@/components/ui/loader";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import toast from "react-hot-toast";
import { useRouter } from "next/router";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import { usePermissions } from "@/lib/permissions";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  FieldLabel,
  formatSettingsDateTime,
  settingsSheetContentClass,
  settingsSheetHeaderClass,
  settingsSheetBodyClass,
  settingsSheetFooterClass,
  SettingsEntityPageHeader,
  SettingsEntitySearch,
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsEntityLoadingRow,
  SettingsEntityPagination,
  SettingsPrimaryButton,
  SettingsPillTabs,
} from "@/components/settings/settings-entity-ui";
import { workspacePath } from "@/lib/workspacePath";

const EMPTY_FORM = { name: "", description: "" };

function getSubTypeDeleteBlockReason(subtype) {
  if (subtype.is_system_default) {
    return "Default sub-types can't be deleted";
  }
  const eventCount = subtype.event_count ?? 0;
  if (eventCount > 0) {
    return `Can't delete: ${eventCount} event(s) use this sub-type. Reassign them first.`;
  }
  return null;
}

export default function EventSubTypesPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManageEventContent: canManage } = usePermissions(workspaceId);
  const router = useRouter();

  const { data: subtypes, isLoading } = useSWR(
    workspaceId ? `/v1/${workspaceId}/types/subtypes/` : null,
    (url) => apiClient.fetch(url),
  );

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [subtypeToDelete, setSubtypeToDelete] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingSubType, setEditingSubType] = useState(null);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });

  const resetForm = () => setFormData({ ...EMPTY_FORM });

  const handleOpenSheet = (subtype = null) => {
    setEditingSubType(subtype);
    if (subtype) {
      setFormData({
        name: subtype.name,
        description: subtype.description || "",
      });
    } else {
      resetForm();
    }
    setIsSheetOpen(true);
  };

  const handleSheetOpenChange = (open) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditingSubType(null);
      resetForm();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) return;
    setIsSubmitting(true);
    try {
      const payload = {
        name: formData.name,
        description: formData.description,
      };
      if (editingSubType) {
        await apiClient.fetch(
          `/v1/${workspaceId}/types/subtypes/${editingSubType.subtype_id}/`,
          { method: "PUT", body: JSON.stringify(payload) },
        );
        toast.success("Sub-type updated");
      } else {
        await apiClient.fetch(`/v1/${workspaceId}/types/subtypes/`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Sub-type created");
      }
      mutate(`/v1/${workspaceId}/types/subtypes/`);
      handleSheetOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Failed to save sub-type");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = (subtype) => {
    const blockReason = getSubTypeDeleteBlockReason(subtype);
    if (blockReason) {
      toast.error(blockReason);
      return;
    }
    setSubtypeToDelete(subtype.subtype_id);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!subtypeToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await apiClient.fetch(
        `/v1/${workspaceId}/types/subtypes/${subtypeToDelete}/`,
        { method: "DELETE" },
      );
      toast.success("Sub-type deleted");
      mutate(`/v1/${workspaceId}/types/subtypes/`);
      setIsDeleteDialogOpen(false);
      setSubtypeToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to delete sub-type");
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  const subtypesList = subtypes?.results ?? [];
  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedSubtypes,
    totalCount: subtypesTotalCount,
    currentPage: subtypesPage,
    setCurrentPage: setSubtypesPage,
    pageSize: subtypesPageSize,
    setPageSize: setSubtypesPageSize,
    totalPages: subtypesTotalPages,
    rangeStart: subtypesRangeStart,
    rangeEnd: subtypesRangeEnd,
    isSearching: isSubtypesSearching,
  } = useSettingsListControls(subtypesList, {
    searchAccessor: (subtype) =>
      [subtype.name, subtype.description].filter(Boolean).join(" "),
  });

  const colSpan = canManage ? 5 : 4;
  const sheetTitle = editingSubType ? "Edit sub-type" : "Create sub-type";

  return (
    <SettingsLayout activeSection="/settings/subtypes">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Event types"
            subtitle="Define types and sub-types for events in your workspace."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={() => handleOpenSheet(null)}>
                Create sub-type
              </SettingsPrimaryButton>
            }
          />

          <SettingsPillTabs
            tabs={[
              { id: "types", label: "Types", icon: Type },
              { id: "sub-types", label: "Sub-types", icon: Layers },
            ]}
            activeId="sub-types"
            onChange={(id) => {
              if (!workspaceId) return;
              router.push(
                workspacePath(
                  workspaceId,
                  id === "sub-types" ? "/settings/sub-types" : "/settings/types",
                ),
              );
            }}
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder="Search sub-types…"
          />

          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                <SettingsEntityTableHead>Description</SettingsEntityTableHead>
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
              {isLoading ? (
                <SettingsEntityLoadingRow
                  colSpan={colSpan}
                  label={
                    <div className="flex items-center justify-center gap-2">
                      <InlineLoader />
                      <span>Loading sub-types…</span>
                    </div>
                  }
                />
              ) : null}
              {!isLoading && subtypesList.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No sub-types yet. Create your first sub-type.
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
              subtypesList.length > 0 &&
              paginatedSubtypes.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  {isSubtypesSearching
                    ? "No sub-types match your search."
                    : "No sub-types on this page."}
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
                paginatedSubtypes.map((subtype) => {
                  const isDefault = subtype.is_system_default;
                  return (
                    <TableRow
                      key={subtype.subtype_id}
                      className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                    >
                      <SettingsEntityTableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-gray-900">
                            {subtype.name}
                          </span>
                          {isDefault ? (
                            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-600">
                              Default
                            </span>
                          ) : null}
                        </div>
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell className="max-w-xs">
                        {subtype.description || "—"}
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell>
                        {subtype.created_by_name || "—"}
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell className="tabular-nums">
                        {formatSettingsDateTime(subtype.created_at)}
                      </SettingsEntityTableCell>
                      {canManage ? (
                        <SettingsEntityTableCell className="w-[5.5rem] text-right">
                          <SettingsTableRowActions
                            onEdit={() => {
                              if (isDefault) {
                                toast.error("Default sub-types can't be edited");
                                return;
                              }
                              handleOpenSheet(subtype);
                            }}
                            onDelete={() => handleDeleteClick(subtype)}
                            editLabel="Edit"
                            deleteLabel="Delete"
                          />
                        </SettingsEntityTableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
            </TableBody>
          </SettingsEntityTableShell>

          <SettingsEntityPagination
            show={!isLoading}
            rangeStart={subtypesRangeStart}
            rangeEnd={subtypesRangeEnd}
            totalCount={subtypesTotalCount}
            currentPage={subtypesPage}
            totalPages={subtypesTotalPages}
            onPageChange={setSubtypesPage}
            pageSize={subtypesPageSize}
            onPageSizeChange={setSubtypesPageSize}
            itemLabel="sub-type"
          />
        </div>

        <Sheet open={isSheetOpen} onOpenChange={handleSheetOpenChange}>
          <SheetContent className={settingsSheetContentClass}>
            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <SheetHeader className={settingsSheetHeaderClass}>
                <SheetTitle className="text-base font-semibold text-gray-900">
                  {sheetTitle}
                </SheetTitle>
              </SheetHeader>
              <div className={settingsSheetBodyClass}>
                <div>
                  <FieldLabel htmlFor="subtype-name">Name</FieldLabel>
                  <Input
                    id="subtype-name"
                    placeholder="Sub-type name"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    required
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="subtype-description">Description</FieldLabel>
                  <Textarea
                    id="subtype-description"
                    placeholder="Optional"
                    value={formData.description}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        description: e.target.value,
                      })
                    }
                    rows={2}
                    className="resize-none rounded-lg border-gray-200 text-sm"
                  />
                </div>
              </div>
              <SheetFooter className={settingsSheetFooterClass}>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-lg px-4 text-sm"
                  disabled={isSubmitting}
                  onClick={() => handleSheetOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="h-9 rounded-lg px-4 text-sm"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving…
                    </>
                  ) : editingSubType ? (
                    "Save"
                  ) : (
                    "Create sub-type"
                  )}
                </Button>
              </SheetFooter>
            </form>
          </SheetContent>
        </Sheet>

        <DeleteDialog
          open={isDeleteDialogOpen}
          onOpenChange={(open) => {
            setIsDeleteDialogOpen(open);
            if (!open) setSubtypeToDelete(null);
          }}
          onConfirm={handleDeleteConfirm}
          title="Delete sub-type?"
          description="This sub-type will be removed from your workspace. This action cannot be undone."
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

EventSubTypesPage.getLayout = function getLayout(page) {
  return page;
};
