// @ts-nocheck
import { useState } from "react";
import useSWR, { mutate } from "swr";
import { Loader2, Target, ListChecks } from "lucide-react";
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
import { objectivesFromApi } from "@/lib/eventGoals";

const OBJECTIVE_COLORS = [
  "#3B82F6",
  "#8B5CF6",
  "#10B981",
  "#F59E0B",
  "#EC4899",
  "#EF4444",
  "#06B6D4",
  "#6366F1",
];

const EMPTY_FORM = {
  name: "",
  description: "",
  color: OBJECTIVE_COLORS[0],
};

function getObjectiveDeleteBlockReason(objective) {
  if (objective.is_system_default) {
    return "Default objectives can't be deleted";
  }
  return null;
}

export default function ObjectivesSettingsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManageEventContent: canManage } = usePermissions(workspaceId);
  const router = useRouter();

  const { data, error, isLoading } = useSWR(
    workspaceId ? `/v1/${workspaceId}/event-objectives/` : null,
    (url) => apiClient.fetch(url),
  );

  const objectives = objectivesFromApi(data);

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [objectiveToDelete, setObjectiveToDelete] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingObjective, setEditingObjective] = useState(null);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });

  const resetForm = () => setFormData({ ...EMPTY_FORM });

  const handleOpenSheet = (objective = null) => {
    setEditingObjective(objective);
    if (objective) {
      setFormData({
        name: objective.name,
        description: objective.description || "",
        color: objective.color || OBJECTIVE_COLORS[0],
      });
    } else {
      resetForm();
    }
    setIsSheetOpen(true);
  };

  const handleSheetOpenChange = (open) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditingObjective(null);
      resetForm();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) return;
    setIsSubmitting(true);
    try {
      const payload = {
        name: formData.name.trim(),
        description: formData.description,
        color: formData.color,
      };
      if (editingObjective) {
        await apiClient.fetch(
          `/v1/${workspaceId}/event-objectives/${editingObjective.id}/`,
          { method: "PATCH", body: JSON.stringify(payload) },
        );
        toast.success("Objective updated");
      } else {
        await apiClient.fetch(`/v1/${workspaceId}/event-objectives/`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Objective created");
      }
      handleSheetOpenChange(false);
      mutate(`/v1/${workspaceId}/event-objectives/`);
    } catch (err) {
      toast.error(err.message || "Failed to save objective");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = (objective) => {
    const blockReason = getObjectiveDeleteBlockReason(objective);
    if (blockReason) {
      toast.error(blockReason);
      return;
    }
    setObjectiveToDelete(objective.id);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!objectiveToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await apiClient.fetch(
        `/v1/${workspaceId}/event-objectives/${objectiveToDelete}/`,
        { method: "DELETE" },
      );
      toast.success("Objective deleted");
      mutate(`/v1/${workspaceId}/event-objectives/`);
      setIsDeleteDialogOpen(false);
      setObjectiveToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to delete objective");
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedObjectives,
    totalCount,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalPages,
    rangeStart,
    rangeEnd,
    isSearching,
  } = useSettingsListControls(objectives, {
    searchAccessor: (objective) =>
      [
        objective.name,
        objective.description,
        ...(objective.key_results?.map((kr) => kr.name) ?? []),
      ]
        .filter(Boolean)
        .join(" "),
  });

  const colSpan = canManage ? 5 : 4;
  const sheetTitle = editingObjective ? "Edit objective" : "Create objective";
  const onKeyResultsTab =
    router.pathname.includes("/key-results") ||
    router.asPath.includes("/key-results");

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
                <SettingsPrimaryButton onClick={() => handleOpenSheet(null)}>
                  Create objective
                </SettingsPrimaryButton>
              ) : null
            }
          />

          <SettingsPillTabs
            tabs={[
              { id: "objectives", label: "Objectives", icon: Target },
              { id: "key-results", label: "Key results", icon: ListChecks },
            ]}
            activeId={onKeyResultsTab ? "key-results" : "objectives"}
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
            placeholder="Search objectives…"
          />

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-sm text-red-700">
              Could not load objectives.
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
                      Key results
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
                          <span>Loading objectives…</span>
                        </div>
                      }
                    />
                  ) : null}
                  {!isLoading && objectives.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      No objectives yet. Create your first objective to get
                      started.
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                  objectives.length > 0 &&
                  paginatedObjectives.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      {isSearching
                        ? "No objectives match your search."
                        : "No objectives on this page."}
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                    paginatedObjectives.map((objective) => {
                      const isDefault = objective.is_system_default;
                      const activeKeyResults = (
                        objective.key_results || []
                      ).filter((kr) => kr.is_active !== false);
                      return (
                        <TableRow
                          key={objective.id}
                          className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                        >
                          <SettingsEntityTableCell>
                            <div className="flex items-center gap-2">
                              {objective.color ? (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: objective.color }}
                                />
                              ) : null}
                              <span className="font-medium text-gray-900">
                                {objective.name}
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
                              {activeKeyResults.length > 0 ? (
                                activeKeyResults.map((kr) => (
                                  <span
                                    key={kr.id}
                                    title={kr.name}
                                    className="inline-block max-w-[9rem] truncate rounded-full bg-gray-100 px-2 py-0.5 text-center text-xs text-gray-700"
                                  >
                                    {kr.name}
                                  </span>
                                ))
                              ) : (
                                "—"
                              )}
                            </div>
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell>
                            {objective.created_by_name || "—"}
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell className="tabular-nums">
                            {formatSettingsDateTime(objective.created_at)}
                          </SettingsEntityTableCell>
                          {canManage ? (
                            <SettingsEntityTableCell className="w-[5.5rem] text-right">
                              <SettingsTableRowActions
                                onEdit={() => {
                                  if (isDefault) {
                                    toast.error(
                                      "Default objectives can't be edited",
                                    );
                                    return;
                                  }
                                  handleOpenSheet(objective);
                                }}
                                onDelete={() => handleDeleteClick(objective)}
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
                itemLabel="objective"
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
                  <FieldLabel htmlFor="objective-name">Name</FieldLabel>
                  <Input
                    id="objective-name"
                    placeholder="Objective name"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    required
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="objective-description">
                    Description
                  </FieldLabel>
                  <Textarea
                    id="objective-description"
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
                  <FieldLabel>Color</FieldLabel>
                  <div className="flex flex-wrap gap-2">
                    {OBJECTIVE_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`h-7 w-7 rounded-full ring-2 ring-offset-2 ${
                          formData.color === color
                            ? "ring-gray-900"
                            : "ring-transparent"
                        }`}
                        style={{ backgroundColor: color }}
                        onClick={() => setFormData({ ...formData, color })}
                        aria-label={`Color ${color}`}
                      />
                    ))}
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
                  ) : editingObjective ? (
                    "Save"
                  ) : (
                    "Create objective"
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
            if (!open) setObjectiveToDelete(null);
          }}
          onConfirm={handleDeleteConfirm}
          title="Delete objective?"
          description="This objective will be removed from your workspace. This action cannot be undone."
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

ObjectivesSettingsPage.getLayout = function getLayout(page) {
  return page;
};
