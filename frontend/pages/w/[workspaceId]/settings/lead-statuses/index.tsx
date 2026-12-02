// @ts-nocheck
import { useState } from "react";
import useSWR, { mutate } from "swr";
import { Loader2 } from "lucide-react";
import { InlineLoader } from "@/components/ui/loader";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import toast from "react-hot-toast";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import { LEAD_STATUS_COLORS, leadStatusesList } from "@/lib/lead-statuses";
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
} from "@/components/settings/settings-entity-ui";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import { cn } from "@/lib/utils";

const DEFAULT_FORM = {
  name: "",
  slug: "",
  color: LEAD_STATUS_COLORS[0].value,
  order: 0,
  is_default: false,
};

function getStatusDeleteBlockReason(row) {
  if (row.is_system) {
    return "System statuses can't be deleted";
  }
  if (row.is_default) {
    return "Can't delete the default status";
  }
  const leadCount = row.lead_count ?? 0;
  if (leadCount > 0) {
    return `Can't delete: ${leadCount} lead(s) use this status. Deactivate instead.`;
  }
  return null;
}

export default function LeadStatusesPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManage } = useWorkspaceAdminSettingsAccess(userData, workspaceId);

  const listUrl = workspaceId
    ? `/v1/${workspaceId}/lead-statuses/?include_inactive=1`
    : null;

  const { data, isLoading } = useSWR(listUrl, (url) => apiClient.fetch(url));
  const statuses = leadStatusesList(data);

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [statusToDelete, setStatusToDelete] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingStatus, setEditingStatus] = useState(null);
  const [formData, setFormData] = useState({ ...DEFAULT_FORM });

  const resetForm = () => setFormData({ ...DEFAULT_FORM });

  const handleOpenSheet = (row = null) => {
    setEditingStatus(row);
    if (row) {
      setFormData({
        name: row.name,
        slug: row.slug,
        color: row.color || LEAD_STATUS_COLORS[0].value,
        order: row.order ?? 0,
        is_default: row.is_default,
      });
    } else {
      resetForm();
    }
    setIsSheetOpen(true);
  };

  const handleSheetOpenChange = (open) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditingStatus(null);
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
        color: formData.color,
        order: Number(formData.order) || 0,
        is_default: formData.is_default,
      };
      if (!editingStatus?.is_system) {
        payload.slug = formData.slug.trim() || undefined;
      }
      if (editingStatus) {
        await apiClient.fetch(
          `/v1/${workspaceId}/lead-statuses/${editingStatus.id}/`,
          { method: "PATCH", body: JSON.stringify(payload) },
        );
        toast.success("Status updated");
      } else {
        await apiClient.fetch(`/v1/${workspaceId}/lead-statuses/`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Status created");
      }
      mutate(listUrl);
      handleSheetOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Failed to save status");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = (row) => {
    const blockReason = getStatusDeleteBlockReason(row);
    if (blockReason) {
      toast.error(blockReason);
      return;
    }
    setStatusToDelete(row);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!statusToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await apiClient.fetch(
        `/v1/${workspaceId}/lead-statuses/${statusToDelete.id}/`,
        { method: "DELETE" },
      );
      toast.success("Status deleted");
      mutate(listUrl);
      setIsDeleteDialogOpen(false);
      setStatusToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to delete status");
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeactivate = async (row) => {
    if (!workspaceId) return;
    try {
      await apiClient.fetch(
        `/v1/${workspaceId}/lead-statuses/${row.id}/deactivate/`,
        { method: "POST" },
      );
      toast.success("Status deactivated");
      mutate(listUrl);
    } catch (err) {
      toast.error(err.message || "Failed to deactivate");
    }
  };

  const handleActivate = async (row) => {
    if (!workspaceId) return;
    try {
      await apiClient.fetch(
        `/v1/${workspaceId}/lead-statuses/${row.id}/activate/`,
        { method: "POST" },
      );
      toast.success("Status activated");
      mutate(listUrl);
    } catch (err) {
      toast.error(err.message || "Failed to activate");
    }
  };

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedStatuses,
    totalCount: statusesTotalCount,
    currentPage: statusesPage,
    setCurrentPage: setStatusesPage,
    pageSize: statusesPageSize,
    setPageSize: setStatusesPageSize,
    totalPages: statusesTotalPages,
    rangeStart: statusesRangeStart,
    rangeEnd: statusesRangeEnd,
    isSearching: isStatusesSearching,
  } = useSettingsListControls(statuses, {
    searchAccessor: (row) => [row.name, row.slug].filter(Boolean).join(" "),
  });

  const colSpan = canManage ? 6 : 5;
  const sheetTitle = editingStatus ? "Edit status" : "Create status";

  return (
    <SettingsLayout activeSection="/settings/lead-statuses">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Lead statuses"
            subtitle="Define pipeline stages for leads in this workspace."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={() => handleOpenSheet(null)}>
                Create status
              </SettingsPrimaryButton>
            }
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder="Search statuses…"
          />

          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead>Slug</SettingsEntityTableHead>
                <SettingsEntityTableHead>Leads</SettingsEntityTableHead>
                <SettingsEntityTableHead>Order</SettingsEntityTableHead>
                <SettingsEntityTableHead>Created</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="w-28 text-right">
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
                      <span>Loading statuses…</span>
                    </div>
                  }
                />
              ) : null}
              {!isLoading && statuses.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No statuses yet. Create your first status.
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
              statuses.length > 0 &&
              paginatedStatuses.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  {isStatusesSearching
                    ? "No statuses match your search."
                    : "No statuses on this page."}
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
                paginatedStatuses.map((row) => (
                  <TableRow
                    key={row.id}
                    className={cn(
                      "group border-b border-gray-100 last:border-0 hover:bg-gray-50/60",
                      !row.is_active && "opacity-60",
                    )}
                  >
                    <SettingsEntityTableCell>
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/5"
                          style={{ backgroundColor: row.color }}
                          aria-hidden
                        />
                        <span className="truncate font-medium text-gray-900">
                          {row.name}
                        </span>
                        {row.is_default ? (
                          <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-600">
                            Default
                          </span>
                        ) : null}
                        {!row.is_active ? (
                          <span className="shrink-0 text-xs text-gray-500">
                            Inactive
                          </span>
                        ) : null}
                      </div>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="font-mono text-xs">
                      {row.slug}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="tabular-nums">
                      {row.lead_count ?? 0}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="tabular-nums">
                      {row.order}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="whitespace-nowrap tabular-nums">
                      {formatSettingsDateTime(row.created_at)}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="w-28 text-right">
                        <div className="inline-flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                          <SettingsTableRowActions
                            onEdit={() => handleOpenSheet(row)}
                            onDelete={() => handleDeleteClick(row)}
                            editLabel="Edit"
                            deleteLabel="Delete"
                            className="opacity-100"
                          />
                          {!row.is_default ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 px-2 text-xs text-gray-600"
                              onClick={() =>
                                row.is_active
                                  ? handleDeactivate(row)
                                  : handleActivate(row)
                              }
                            >
                              {row.is_active ? "Deactivate" : "Activate"}
                            </Button>
                          ) : null}
                        </div>
                      </SettingsEntityTableCell>
                    ) : null}
                  </TableRow>
                ))}
            </TableBody>
          </SettingsEntityTableShell>

          <SettingsEntityPagination
            show={!isLoading}
            rangeStart={statusesRangeStart}
            rangeEnd={statusesRangeEnd}
            totalCount={statusesTotalCount}
            currentPage={statusesPage}
            totalPages={statusesTotalPages}
            onPageChange={setStatusesPage}
            pageSize={statusesPageSize}
            onPageSizeChange={setStatusesPageSize}
            itemLabel="status"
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
                  <FieldLabel htmlFor="status-name">Name</FieldLabel>
                  <Input
                    id="status-name"
                    placeholder="Status name"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    required
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="status-slug">Slug</FieldLabel>
                  <Input
                    id="status-slug"
                    placeholder="status_slug"
                    value={
                      editingStatus?.is_system
                        ? editingStatus.slug
                        : formData.slug
                    }
                    onChange={(e) =>
                      setFormData({ ...formData, slug: e.target.value })
                    }
                    disabled={Boolean(editingStatus?.is_system)}
                    className="h-10 rounded-lg border-gray-200 font-mono text-sm disabled:bg-gray-50"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="status-order">Order</FieldLabel>
                  <Input
                    id="status-order"
                    type="number"
                    min={0}
                    value={formData.order}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        order: parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="status-default"
                    checked={formData.is_default}
                    onCheckedChange={(checked) =>
                      setFormData({
                        ...formData,
                        is_default: Boolean(checked),
                      })
                    }
                  />
                  <FieldLabel htmlFor="status-default">
                    Default for new leads
                  </FieldLabel>
                </div>
                <div>
                  <FieldLabel>Color</FieldLabel>
                  <div className="flex flex-wrap items-center gap-2">
                    {LEAD_STATUS_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        aria-label={c.name}
                        className={cn(
                          "h-7 w-7 rounded-full border-2 transition-all",
                          formData.color === c.value
                            ? "border-gray-900 ring-2 ring-gray-200 ring-offset-1"
                            : "border-transparent hover:scale-105",
                        )}
                        style={{ backgroundColor: c.value }}
                        onClick={() =>
                          setFormData({ ...formData, color: c.value })
                        }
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
                  ) : editingStatus ? (
                    "Save"
                  ) : (
                    "Create status"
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
            if (!open) setStatusToDelete(null);
          }}
          onConfirm={handleDeleteConfirm}
          title="Delete status?"
          description={
            statusToDelete
              ? `"${statusToDelete.name}" will be removed. This cannot be undone.`
              : "This status will be removed. This cannot be undone."
          }
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

LeadStatusesPage.getLayout = function getLayout(page) {
  return page;
};
