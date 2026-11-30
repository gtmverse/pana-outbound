// @ts-nocheck
import { useState, useEffect, useMemo } from "react";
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

const EMPTY_FORM = { name: "", description: "", subtypes: [] };

function getTypeDeleteBlockReason(type) {
  if (type.is_system_default) {
    return "Default types can't be deleted";
  }
  const eventCount = type.event_count ?? 0;
  if (eventCount > 0) {
    return `Can't delete: ${eventCount} event(s) use this type. Reassign them first.`;
  }
  return null;
}

export default function TypesPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManageEventContent: canManage } = usePermissions(workspaceId);
  const router = useRouter();

  const { data: types, error, isLoading } = useSWR(
    workspaceId ? `/v1/${workspaceId}/types/` : null,
    (url) => apiClient.fetch(url),
  );

  const { data: subtypes } = useSWR(
    workspaceId ? `/v1/${workspaceId}/types/subtypes/` : null,
    (url) => apiClient.fetch(url),
  );

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [typeToDelete, setTypeToDelete] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingType, setEditingType] = useState(null);
  const [subtypeSearch, setSubtypeSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [formData, setFormData] = useState({ ...EMPTY_FORM });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(subtypeSearch), 250);
    return () => clearTimeout(timer);
  }, [subtypeSearch]);

  const filteredSubtypes = useMemo(() => {
    if (!subtypes?.results) return [];
    const search = debouncedSearch.trim().toLowerCase();
    if (!search) return subtypes.results;
    return subtypes.results.filter(
      (subtype) =>
        subtype.name?.toLowerCase().includes(search) ||
        subtype.description?.toLowerCase().includes(search),
    );
  }, [subtypes, debouncedSearch]);

  const resetForm = () => setFormData({ ...EMPTY_FORM });

  const handleOpenSheet = (type = null) => {
    setEditingType(type);
    if (type) {
      setFormData({
        name: type.name,
        description: type.description || "",
        subtypes: type.subtypes || [],
      });
    } else {
      resetForm();
    }
    setSubtypeSearch("");
    setIsSheetOpen(true);
  };

  const handleSheetOpenChange = (open) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditingType(null);
      resetForm();
      setSubtypeSearch("");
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
        subtypes: formData.subtypes,
      };
      if (editingType) {
        await apiClient.fetch(
          `/v1/${workspaceId}/types/${editingType.type_id}/`,
          { method: "PUT", body: JSON.stringify(payload) },
        );
        toast.success("Type updated");
      } else {
        await apiClient.fetch(`/v1/${workspaceId}/types/`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Type created");
      }
      handleSheetOpenChange(false);
      mutate(`/v1/${workspaceId}/types/`);
    } catch (err) {
      toast.error(err.message || "Failed to save type");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = (type) => {
    const blockReason = getTypeDeleteBlockReason(type);
    if (blockReason) {
      toast.error(blockReason);
      return;
    }
    setTypeToDelete(type.type_id);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!typeToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await apiClient.fetch(`/v1/${workspaceId}/types/${typeToDelete}/`, {
        method: "DELETE",
      });
      toast.success("Type deleted");
      mutate(`/v1/${workspaceId}/types/`);
      setIsDeleteDialogOpen(false);
      setTypeToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to delete type");
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  const typesList = types?.results ?? [];
  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedTypes,
    totalCount: typesTotalCount,
    currentPage: typesPage,
    setCurrentPage: setTypesPage,
    pageSize: typesPageSize,
    setPageSize: setTypesPageSize,
    totalPages: typesTotalPages,
    rangeStart: typesRangeStart,
    rangeEnd: typesRangeEnd,
    isSearching: isTypesSearching,
  } = useSettingsListControls(typesList, {
    searchAccessor: (type) =>
      [
        type.name,
        type.description,
        ...(type.subtypes_data?.map((s) => s.name) ?? []),
      ]
        .filter(Boolean)
        .join(" "),
  });

  const colSpan = canManage ? 5 : 4;
  const sheetTitle = editingType ? "Edit type" : "Create type";
  const onSubTypesTab =
    router.pathname.includes("/sub-types") ||
    router.asPath.includes("/sub-types");

  return (
    <SettingsLayout activeSection="/settings/types">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Event types"
            subtitle="Define types and sub-types for events in your workspace."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={() => handleOpenSheet(null)}>
                Create type
              </SettingsPrimaryButton>
            }
          />

          <SettingsPillTabs
            tabs={[
              { id: "types", label: "Types", icon: Type },
              { id: "sub-types", label: "Sub-types", icon: Layers },
            ]}
            activeId={onSubTypesTab ? "sub-types" : "types"}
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
            placeholder="Search types…"
          />

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-sm text-red-700">
              Could not load types.
            </div>
          ) : (
            <>
              <SettingsEntityTableShell tableClassName="w-full table-fixed">
                <TableHeader>
                  <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                    <SettingsEntityTableHead className="w-[18%]">
                      Name
                    </SettingsEntityTableHead>
                    <SettingsEntityTableHead className="w-[36%]">
                      Sub-types
                    </SettingsEntityTableHead>
                    <SettingsEntityTableHead className="w-[16%]">
                      Created by
                    </SettingsEntityTableHead>
                    <SettingsEntityTableHead className="w-[18%]">
                      Created
                    </SettingsEntityTableHead>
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
                          <span>Loading types…</span>
                        </div>
                      }
                    />
                  ) : null}
                  {!isLoading && typesList.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      No types yet. Create your first type to get started.
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                  typesList.length > 0 &&
                  paginatedTypes.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      {isTypesSearching
                        ? "No types match your search."
                        : "No types on this page."}
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                    paginatedTypes.map((type) => {
                      const isDefault = type.is_system_default;
                      return (
                        <TableRow
                          key={type.type_id}
                          className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                        >
                          <SettingsEntityTableCell>
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-gray-900">
                                {type.name}
                              </span>
                              {isDefault ? (
                                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-600">
                                  Default
                                </span>
                              ) : null}
                            </div>
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell className="align-top whitespace-normal">
                            <div className="flex max-w-full flex-wrap gap-1.5">
                              {type?.subtypes_data?.length > 0 ? (
                                type.subtypes_data.map((subtype) => (
                                  <span
                                    key={subtype.subtype_id}
                                    title={subtype.name}
                                    className="inline-block w-[7.5rem] truncate rounded-full bg-gray-100 px-2 py-0.5 text-center text-xs text-gray-700"
                                  >
                                    {subtype.name}
                                  </span>
                                ))
                              ) : (
                                "—"
                              )}
                            </div>
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell>
                            {type.created_by_name || "—"}
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell className="tabular-nums">
                            {formatSettingsDateTime(type.created_at)}
                          </SettingsEntityTableCell>
                          {canManage ? (
                            <SettingsEntityTableCell className="w-[5.5rem] text-right">
                              <SettingsTableRowActions
                                onEdit={() => {
                                  if (isDefault) {
                                    toast.error("Default types can't be edited");
                                    return;
                                  }
                                  handleOpenSheet(type);
                                }}
                                onDelete={() => handleDeleteClick(type)}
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
                rangeStart={typesRangeStart}
                rangeEnd={typesRangeEnd}
                totalCount={typesTotalCount}
                currentPage={typesPage}
                totalPages={typesTotalPages}
                onPageChange={setTypesPage}
                pageSize={typesPageSize}
                onPageSizeChange={setTypesPageSize}
                itemLabel="type"
              />
            </>
          )}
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
                  <FieldLabel htmlFor="type-name">Name</FieldLabel>
                  <Input
                    id="type-name"
                    placeholder="Type name"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    required
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="type-description">Description</FieldLabel>
                  <Textarea
                    id="type-description"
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
                <div>
                  <FieldLabel>Sub-types</FieldLabel>
                  <Input
                    placeholder="Search sub-types…"
                    value={subtypeSearch}
                    onChange={(e) => setSubtypeSearch(e.target.value)}
                    className="mb-2 h-10 rounded-lg border-gray-200"
                  />
                  {formData.subtypes.length > 0 ? (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {formData.subtypes.map((selectedId) => {
                        const subtype = subtypes?.results?.find(
                          (s) => s.subtype_id === selectedId,
                        );
                        if (!subtype) return null;
                        return (
                          <span
                            key={selectedId}
                            className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700"
                          >
                            {subtype.name}
                            <button
                              type="button"
                              className="text-gray-400 hover:text-gray-700"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  subtypes: formData.subtypes.filter(
                                    (id) => id !== selectedId,
                                  ),
                                })
                              }
                              aria-label={`Remove ${subtype.name}`}
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-gray-200">
                    {filteredSubtypes.length === 0 ? (
                      <p className="px-3 py-4 text-center text-sm text-gray-500">
                        No matching sub-types
                      </p>
                    ) : (
                      filteredSubtypes.map((subtype) => {
                        const checked = formData.subtypes.includes(
                          subtype.subtype_id,
                        );
                        return (
                          <label
                            key={subtype.subtype_id}
                            className="flex cursor-pointer items-center gap-3 border-b border-gray-100 px-3 py-2.5 last:border-0 hover:bg-gray-50"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setFormData({
                                    ...formData,
                                    subtypes: [
                                      ...formData.subtypes,
                                      subtype.subtype_id,
                                    ],
                                  });
                                } else {
                                  setFormData({
                                    ...formData,
                                    subtypes: formData.subtypes.filter(
                                      (id) => id !== subtype.subtype_id,
                                    ),
                                  });
                                }
                              }}
                              className="h-4 w-4 rounded border-gray-300"
                            />
                            <span className="text-sm text-gray-800">
                              {subtype.name}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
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
                  ) : editingType ? (
                    "Save"
                  ) : (
                    "Create type"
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
            if (!open) setTypeToDelete(null);
          }}
          onConfirm={handleDeleteConfirm}
          title="Delete type?"
          description="This type will be removed from your workspace. This action cannot be undone."
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

TypesPage.getLayout = function getLayout(page) {
  return page;
};
