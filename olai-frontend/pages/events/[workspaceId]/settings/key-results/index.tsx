// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR, { mutate } from "swr";
import { Loader2, Target, ListChecks } from "lucide-react";
import { InlineLoader } from "@/components/ui/loader";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import {
  keyResultsFromObjectives,
  objectivesFromApi,
} from "@/lib/eventGoals";

const EMPTY_FORM = { name: "", objective_id: "" };

function getKeyResultDeleteBlockReason(row) {
  if (row.is_system_default || row.objective_is_system_default) {
    return "Default key results can't be deleted";
  }
  return null;
}

export default function KeyResultsSettingsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManageEventContent: canManage } = usePermissions(workspaceId);
  const router = useRouter();

  const { data, error, isLoading } = useSWR(
    workspaceId ? `/v1/${workspaceId}/event-objectives/` : null,
    (url) => apiClient.fetch(url),
  );

  const objectives = objectivesFromApi(data);
  const customObjectives = useMemo(
    () => objectives.filter((objective) => !objective.is_system_default),
    [objectives],
  );
  const keyResults = useMemo(
    () => keyResultsFromObjectives(objectives),
    [objectives],
  );

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [keyResultToDelete, setKeyResultToDelete] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingKeyResult, setEditingKeyResult] = useState(null);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });

  const resetForm = () =>
    setFormData({
      ...EMPTY_FORM,
      objective_id: customObjectives[0]?.id || "",
    });

  const handleOpenSheet = (row = null) => {
    setEditingKeyResult(row);
    if (row) {
      setFormData({
        name: row.name,
        objective_id: row.objective_id,
      });
    } else {
      resetForm();
    }
    setIsSheetOpen(true);
  };

  const handleSheetOpenChange = (open) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditingKeyResult(null);
      resetForm();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) return;
    const objectiveId = formData.objective_id;
    if (!objectiveId) {
      toast.error("Select an objective");
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = { name: formData.name.trim() };
      if (editingKeyResult) {
        await apiClient.fetch(
          `/v1/${workspaceId}/event-objectives/${editingKeyResult.objective_id}/key-results/${editingKeyResult.id}/`,
          { method: "PATCH", body: JSON.stringify(payload) },
        );
        toast.success("Key result updated");
      } else {
        await apiClient.fetch(
          `/v1/${workspaceId}/event-objectives/${objectiveId}/key-results/`,
          { method: "POST", body: JSON.stringify(payload) },
        );
        toast.success("Key result created");
      }
      mutate(`/v1/${workspaceId}/event-objectives/`);
      handleSheetOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Failed to save key result");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = (row) => {
    const blockReason = getKeyResultDeleteBlockReason(row);
    if (blockReason) {
      toast.error(blockReason);
      return;
    }
    setKeyResultToDelete(row);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!keyResultToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await apiClient.fetch(
        `/v1/${workspaceId}/event-objectives/${keyResultToDelete.objective_id}/key-results/${keyResultToDelete.id}/`,
        { method: "DELETE" },
      );
      toast.success("Key result deleted");
      mutate(`/v1/${workspaceId}/event-objectives/`);
      setIsDeleteDialogOpen(false);
      setKeyResultToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to delete key result");
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedKeyResults,
    totalCount,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalPages,
    rangeStart,
    rangeEnd,
    isSearching,
  } = useSettingsListControls(keyResults, {
    searchAccessor: (row) =>
      [row.name, row.objective_name].filter(Boolean).join(" "),
  });

  const colSpan = canManage ? 4 : 3;
  const sheetTitle = editingKeyResult ? "Edit key result" : "Create key result";
  const canCreateKeyResult = customObjectives.length > 0;

  return (
    <SettingsLayout activeSection="/settings/objectives">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Event objectives"
            subtitle="Define objectives and key results for events in your workspace."
            canManage={canManage}
            action={
              canManage ? (
                <SettingsPrimaryButton
                  onClick={() => {
                    if (!canCreateKeyResult) {
                      toast.error(
                        "Create a custom objective before adding key results",
                      );
                      return;
                    }
                    handleOpenSheet(null);
                  }}
                >
                  Create key result
                </SettingsPrimaryButton>
              ) : null
            }
          />

          <SettingsPillTabs
            tabs={[
              { id: "objectives", label: "Objectives", icon: Target },
              { id: "key-results", label: "Key results", icon: ListChecks },
            ]}
            activeId="key-results"
            onChange={(id) => {
              if (!workspaceId) return;
              router.push(
                workspacePath(
                  workspaceId,
                  id === "key-results"
                    ? "/settings/key-results"
                    : "/settings/objectives",
                ),
              );
            }}
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder="Search key results…"
          />

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-sm text-red-700">
              Could not load key results.
            </div>
          ) : (
            <>
              <SettingsEntityTableShell>
                <TableHeader>
                  <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                    <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                    <SettingsEntityTableHead>Objective</SettingsEntityTableHead>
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
                          <span>Loading key results…</span>
                        </div>
                      }
                    />
                  ) : null}
                  {!isLoading && keyResults.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      No key results yet.
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                  keyResults.length > 0 &&
                  paginatedKeyResults.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      {isSearching
                        ? "No key results match your search."
                        : "No key results on this page."}
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                    paginatedKeyResults.map((row) => {
                      const isDefault =
                        row.is_system_default || row.objective_is_system_default;
                      return (
                        <TableRow
                          key={row.id}
                          className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                        >
                          <SettingsEntityTableCell>
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-gray-900">
                                {row.name}
                              </span>
                              {isDefault ? (
                                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-600">
                                  Default
                                </span>
                              ) : null}
                            </div>
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell>
                            {row.objective_name || "—"}
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell className="tabular-nums">
                            {formatSettingsDateTime(row.created_at)}
                          </SettingsEntityTableCell>
                          {canManage ? (
                            <SettingsEntityTableCell className="w-[5.5rem] text-right">
                              <SettingsTableRowActions
                                onEdit={() => {
                                  if (isDefault) {
                                    toast.error(
                                      "Default key results can't be edited",
                                    );
                                    return;
                                  }
                                  handleOpenSheet(row);
                                }}
                                onDelete={() => handleDeleteClick(row)}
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
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                totalCount={totalCount}
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                pageSize={pageSize}
                onPageSizeChange={setPageSize}
                itemLabel="key result"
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
                {!editingKeyResult ? (
                  <div>
                    <FieldLabel htmlFor="kr-objective">Objective</FieldLabel>
                    <Select
                      value={formData.objective_id}
                      onValueChange={(value) =>
                        setFormData({ ...formData, objective_id: value })
                      }
                    >
                      <SelectTrigger
                        id="kr-objective"
                        className="h-10 rounded-lg border-gray-200"
                      >
                        <SelectValue placeholder="Select objective" />
                      </SelectTrigger>
                      <SelectContent>
                        {customObjectives.map((objective) => (
                          <SelectItem key={objective.id} value={objective.id}>
                            {objective.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                <div>
                  <FieldLabel htmlFor="kr-name">Name</FieldLabel>
                  <Input
                    id="kr-name"
                    placeholder="Key result name"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    required
                    className="h-10 rounded-lg border-gray-200"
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
                  ) : editingKeyResult ? (
                    "Save"
                  ) : (
                    "Create key result"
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
            if (!open) setKeyResultToDelete(null);
          }}
          onConfirm={handleDeleteConfirm}
          title="Delete key result?"
          description="This key result will be removed from your workspace. This action cannot be undone."
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

KeyResultsSettingsPage.getLayout = function getLayout(page) {
  return page;
};
