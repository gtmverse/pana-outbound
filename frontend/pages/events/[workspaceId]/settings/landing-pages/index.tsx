// @ts-nocheck
import { useMemo, useState } from "react";
import { useRouter } from "next/router";
import useSWR, { mutate } from "swr";
import { format } from "date-fns";
import { Star } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { InlineLoader } from "@/components/ui/loader";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import { CreateLandingPageDialog } from "@/components/landing-pages/CreateLandingPageDialog";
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
} from "@/components/settings/settings-entity-ui";
import { usePermissions } from "@/lib/permissions";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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
      {status === "published" ? "Published" : "Draft"}
    </span>
  );
}

export default function LandingPagesSettingsPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const { canManageEventContent: canManage } = usePermissions(workspaceId);

  const { data: rows, isLoading } = useSWR(
    workspaceId ? ["landing-pages", workspaceId] : null,
    () => apiClient.getLandingPages(workspaceId),
  );

  const list = useMemo(
    () => (Array.isArray(rows) ? rows : rows?.results ?? []),
    [rows],
  );

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedList,
    totalCount: landingPagesTotalCount,
    currentPage: landingPagesPage,
    setCurrentPage: setLandingPagesPage,
    pageSize: landingPagesPageSize,
    setPageSize: setLandingPagesPageSize,
    totalPages: landingPagesTotalPages,
    rangeStart: landingPagesRangeStart,
    rangeEnd: landingPagesRangeEnd,
    isSearching: isLandingPagesSearching,
  } = useSettingsListControls(list, {
    searchAccessor: (lp) =>
      [lp.name, lp.description, lp.event_name].filter(Boolean).join(" "),
  });

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiClient.deleteLandingPage(workspaceId, deleteTarget.id);
      mutate(["landing-pages", workspaceId]);
      setDeleteTarget(null);
      toast.success("Landing page deleted");
    } catch {
      toast.error("Failed to delete landing page");
    } finally {
      setDeleting(false);
    }
  };

  const setDefault = async (lp) => {
    try {
      await apiClient.updateLandingPage(workspaceId, lp.id, { is_default: true });
      mutate(["landing-pages", workspaceId]);
      toast.success("Set as default");
    } catch {
      toast.error("Could not set as default");
    }
  };

  const openPage = (id) => {
    router.push(workspacePath(workspaceId, `/settings/landing-pages/${id}`));
  };

  const colSpan = canManage ? 7 : 6;

  return (
    <SettingsLayout activeSection="/settings/landing-pages">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Landing pages"
            subtitle="Reusable templates and named landing pages created for events."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={() => setShowCreate(true)}>
                Create landing page
              </SettingsPrimaryButton>
            }
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder="Search landing pages…"
          />

          <SettingsEntityTableShell tableClassName="table-fixed w-full">
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead className="w-[22%]">
                  Name
                </SettingsEntityTableHead>
                <SettingsEntityTableHead className="w-[18%]">
                  Used for
                </SettingsEntityTableHead>
                <SettingsEntityTableHead className="w-[140px]">
                  Description
                </SettingsEntityTableHead>
                <SettingsEntityTableHead className="w-[11%]">
                  Default
                </SettingsEntityTableHead>
                <SettingsEntityTableHead className="w-[11%]">
                  Status
                </SettingsEntityTableHead>
                <SettingsEntityTableHead className="w-[14%]">
                  Updated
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
                      <span>Loading landing pages…</span>
                    </div>
                  }
                />
              ) : null}
              {!isLoading && list.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No landing pages yet. Create your first template to get
                  started.
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
              list.length > 0 &&
              paginatedList.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  {isLandingPagesSearching
                    ? "No landing pages match your search."
                    : "No landing pages on this page."}
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
                paginatedList.map((lp) => (
                  <TableRow
                    key={lp.id}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openPage(lp.id);
                      }
                    }}
                    onClick={() => openPage(lp.id)}
                    className="group cursor-pointer border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                  >
                    <SettingsEntityTableCell>
                      <span className="font-medium text-gray-900">
                        {lp.name}
                      </span>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="max-w-0">
                      {lp.event_name ? (
                        <span className="block truncate text-gray-600">
                          {lp.event_name}
                        </span>
                      ) : (
                        <span className="text-gray-500">Template</span>
                      )}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="max-w-0">
                      {lp.description ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="block truncate text-gray-600">
                              {lp.description}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent
                            side="top"
                            className="max-w-xs text-xs leading-relaxed"
                          >
                            {lp.description}
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        "—"
                      )}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      {lp.is_default ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                          Default
                        </span>
                      ) : (
                        "—"
                      )}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <StatusBadge status={lp.status} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="whitespace-nowrap tabular-nums">
                      {lp.updated_at
                        ? format(new Date(lp.updated_at), "MMM d, yyyy")
                        : "—"}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="text-right">
                        <div
                          className="inline-flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!lp.is_default && !lp.event ? (
                            <button
                              type="button"
                              className="mr-1 rounded-md px-2 py-1 text-xs text-gray-600 hover:bg-gray-100"
                              onClick={() => setDefault(lp)}
                            >
                              Set default
                            </button>
                          ) : null}
                          <SettingsTableRowActions
                            onEdit={() => openPage(lp.id)}
                            onDelete={() => setDeleteTarget(lp)}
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
            rangeStart={landingPagesRangeStart}
            rangeEnd={landingPagesRangeEnd}
            totalCount={landingPagesTotalCount}
            currentPage={landingPagesPage}
            totalPages={landingPagesTotalPages}
            onPageChange={setLandingPagesPage}
            pageSize={landingPagesPageSize}
            onPageSizeChange={setLandingPagesPageSize}
            itemLabel="landing page"
          />
        </div>
      </TooltipProvider>

      <CreateLandingPageDialog
        open={showCreate}
        onOpenChange={setShowCreate}
        workspaceId={workspaceId}
        onCreated={() => {
          if (!workspaceId) return;
          mutate(["landing-pages", workspaceId]);
        }}
      />

      <DeleteDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete landing page?"
        description={
          deleteTarget
            ? deleteTarget.event || deleteTarget.event_name
              ? `"${deleteTarget.name}" will be removed from the list. This event keeps its current landing page until you choose a template again.`
              : `"${deleteTarget.name}" will be permanently removed. Events that already copied this template are not affected.`
            : ""
        }
        isLoading={deleting}
      />
    </SettingsLayout>
  );
}
