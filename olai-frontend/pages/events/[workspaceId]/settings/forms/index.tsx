// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import useSWR, { mutate } from "swr";
import { format } from "date-fns";
import { Users, Calendar, MonitorSmartphone, LayoutGrid } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { InlineLoader } from "@/components/ui/loader";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import { CreateFormDialog } from "@/components/forms/CreateFormDialog";
import { workspacePath } from "@/lib/workspacePath";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import {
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
import { usePermissions } from "@/lib/permissions";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";

const MODULE_TABS = [
  { id: "all", label: "All", icon: LayoutGrid },
  { id: "leads", label: "Leads", icon: Users },
  { id: "events", label: "Events", icon: Calendar },
  { id: "demo_bookings", label: "Demo bookings", icon: MonitorSmartphone },
];

const MODULE_OPTIONS = [
  { id: "leads", label: "Leads", icon: Users },
  { id: "events", label: "Events", icon: Calendar },
  { id: "demo_bookings", label: "Demo bookings", icon: MonitorSmartphone },
];

function StatusBadge({ status }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
        status === "published"
          ? "bg-emerald-50 text-emerald-700"
          : "bg-gray-100 text-gray-600",
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          status === "published" ? "bg-emerald-500" : "bg-gray-400",
        )}
      />
      {status === "published" ? "Published" : "Draft"}
    </span>
  );
}

function ModuleBadge({ module }) {
  const opt = MODULE_OPTIONS.find((m) => m.id === module);
  if (!opt) return "—";
  const Icon = opt.icon;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-gray-700">
      <Icon className="h-3.5 w-3.5 text-gray-400" />
      {opt.label}
    </span>
  );
}

export default function FormsSettingsPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [moduleFilter, setModuleFilter] = useState("all");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const { canManageEventContent: canManage } = usePermissions(workspaceId);

  const { data: forms, isLoading } = useSWR(
    workspaceId ? ["forms", workspaceId] : null,
    () => apiClient.getForms(workspaceId),
  );

  const formsList = Array.isArray(forms) ? forms : forms?.results ?? [];

  const moduleFilterFn = useMemo(
    () =>
      moduleFilter === "all"
        ? undefined
        : (form) => form.module === moduleFilter,
    [moduleFilter],
  );

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: filteredForms,
    totalCount: formsTotalCount,
    currentPage: formsPage,
    setCurrentPage: setFormsPage,
    pageSize: formsPageSize,
    setPageSize: setFormsPageSize,
    totalPages: formsTotalPages,
    rangeStart: formsRangeStart,
    rangeEnd: formsRangeEnd,
    isSearching: isFormsSearching,
  } = useSettingsListControls(formsList, {
    filterFn: moduleFilterFn,
    searchAccessor: (form) =>
      [form.name, form.description].filter(Boolean).join(" "),
  });

  useEffect(() => {
    setFormsPage(1);
  }, [moduleFilter, setFormsPage]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiClient.deleteForm(workspaceId, deleteTarget.id);
      mutate(["forms", workspaceId]);
      setDeleteTarget(null);
      toast.success("Form deleted");
    } catch {
      toast.error("Failed to delete form");
    } finally {
      setDeleting(false);
    }
  };

  const openForm = (formId) => {
    router.push(workspacePath(workspaceId, `/settings/forms/${formId}`));
  };

  const colSpan = canManage ? 8 : 7;

  return (
    <SettingsLayout activeSection="/settings/forms">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-6xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Forms"
            subtitle="Build forms to capture leads, registrations, and enquiries."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={() => setShowCreate(true)}>
                Create form
              </SettingsPrimaryButton>
            }
          />

          <SettingsPillTabs
            tabs={MODULE_TABS}
            activeId={moduleFilter}
            onChange={setModuleFilter}
            ariaLabel="Form modules"
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder="Search forms…"
          />

          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                <SettingsEntityTableHead className="min-w-[200px]">
                  Description
                </SettingsEntityTableHead>
                <SettingsEntityTableHead>Module</SettingsEntityTableHead>
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead className="text-right">
                  Views
                </SettingsEntityTableHead>
                <SettingsEntityTableHead className="text-right">
                  Responses
                </SettingsEntityTableHead>
                <SettingsEntityTableHead>Updated</SettingsEntityTableHead>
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
                      <span>Loading forms…</span>
                    </div>
                  }
                />
              ) : null}
              {!isLoading && formsList.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No forms yet. Create your first form to get started.
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
              formsList.length > 0 &&
              filteredForms.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  {isFormsSearching
                    ? "No forms match your search."
                    : "No forms in this module."}
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
                filteredForms.map((form) => (
                  <TableRow
                    key={form.id}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openForm(form.id);
                      }
                    }}
                    onClick={() => openForm(form.id)}
                    className="group cursor-pointer border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                  >
                    <SettingsEntityTableCell>
                      <span className="font-medium text-gray-900">
                        {form.name}
                      </span>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <span className="line-clamp-2">
                        {form.description || "—"}
                      </span>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <ModuleBadge module={form.module} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <StatusBadge status={form.status} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-right tabular-nums">
                      {form.view_count ?? 0}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-right tabular-nums">
                      {form.submission_count ?? 0}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="whitespace-nowrap tabular-nums">
                      {form.updated_at
                        ? format(new Date(form.updated_at), "MMM d, yyyy")
                        : "—"}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="text-right">
                        <div onClick={(e) => e.stopPropagation()}>
                          <SettingsTableRowActions
                          onEdit={() => openForm(form.id)}
                          onDelete={() => setDeleteTarget(form)}
                          editLabel="Edit"
                          deleteLabel="Delete"
                        />
                        </div>
                      </SettingsEntityTableCell>
                    ) : null}
                  </TableRow>
                ))}
            </TableBody>
          </SettingsEntityTableShell>

          <SettingsEntityPagination
            show={!isLoading}
            rangeStart={formsRangeStart}
            rangeEnd={formsRangeEnd}
            totalCount={formsTotalCount}
            currentPage={formsPage}
            totalPages={formsTotalPages}
            onPageChange={setFormsPage}
            pageSize={formsPageSize}
            onPageSizeChange={setFormsPageSize}
            itemLabel="form"
          />
        </div>
      </TooltipProvider>

      <CreateFormDialog
        open={showCreate}
        onOpenChange={setShowCreate}
        workspaceId={workspaceId}
        onCreated={(form) => {
          if (!workspaceId || !form?.id) return;
          mutate(["forms", workspaceId]);
          void router.push(
            workspacePath(workspaceId, `/settings/forms/${form.id}`),
          );
        }}
      />

      <DeleteDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete form?"
        description={
          deleteTarget
            ? `"${deleteTarget.name}" and all responses will be permanently deleted.`
            : ""
        }
        confirmText="Delete"
        isLoading={deleting}
      />
    </SettingsLayout>
  );
}
