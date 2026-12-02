// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Download, Plus } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InlineLoader } from "@/components/ui/loader";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import { cn } from "@/lib/utils";
import {
  formatSettingsDateTime,
  SettingsEntityPageHeader,
  SettingsEntitySearch,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsEntityLoadingRow,
  SettingsEntityPagination,
  SettingsEntityTableHead,
  SettingsEntityTableShell,
} from "@/components/settings/settings-entity-ui";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";

const SOURCE_LABELS = {
  bounce: "Bounce",
  link: "Unsubscribe link",
  manual: "Manual",
};

const SOURCE_STYLES = {
  bounce: "bg-red-50 text-red-700 border-red-100",
  link: "bg-gray-50 text-gray-700 border-gray-200",
  manual: "bg-blue-50 text-blue-700 border-blue-100",
};

function SourceBadge({ source }) {
  const key = String(source || "").toLowerCase();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        SOURCE_STYLES[key] || SOURCE_STYLES.manual,
      )}
    >
      {SOURCE_LABELS[key] || source || "—"}
    </span>
  );
}

function downloadCsv(rows) {
  const header = "email,source,unsubscribed_at";
  const body = (rows || [])
    .map((row) =>
      [row.email, row.source, row.unsubscribed_at || ""]
        .map((value) => `"${String(value || "").replace(/"/g, '""')}"`)
        .join(","),
    )
    .join("\n");
  const blob = new Blob([`${header}\n${body}\n`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "unsubscribed-emails.csv";
  link.click();
  URL.revokeObjectURL(url);
}

async function fetchAllUnsubscribes(workspaceId) {
  const collected = [];
  let page = 1;
  while (page <= 50) {
    const payload = await apiClient.getEmailUnsubscribes(workspaceId, {
      page,
      page_size: 100,
    });
    const batch = payload?.results || payload || [];
    collected.push(...batch);
    if (!payload?.next || batch.length === 0) break;
    page += 1;
  }
  return collected;
}

export default function EmailUnsubscribesPage() {
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const { canManage } = useWorkspaceAdminSettingsAccess(
    userProfile,
    workspaceId,
  );
  const [email, setEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [removeRow, setRemoveRow] = useState(null);
  const [removing, setRemoving] = useState(false);

  const listKey = workspaceId ? `email-unsubscribes-${workspaceId}` : null;
  const { data, isLoading, mutate } = useSWR(listKey, () =>
    fetchAllUnsubscribes(workspaceId),
  );

  const rows = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const {
    search,
    setSearch,
    paginatedItems,
    totalCount,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalPages,
    rangeStart,
    rangeEnd,
    isSearching,
  } = useSettingsListControls(rows, {
    searchAccessor: (row) =>
      [row.email, SOURCE_LABELS[row.source] || row.source]
        .filter(Boolean)
        .join(" "),
  });

  const colSpan = canManage ? 4 : 3;

  const addEmail = async (event) => {
    event.preventDefault();
    if (!canManage || !workspaceId || adding) return;
    const value = email.trim();
    if (!value) return;
    setAdding(true);
    try {
      await apiClient.createEmailUnsubscribe(workspaceId, value);
      toast.success("Email added to the suppression list");
      setEmail("");
      await mutate();
    } catch (err) {
      toast.error(err?.message || "Failed to add email");
    } finally {
      setAdding(false);
    }
  };

  const exportAll = () => {
    if (!rows.length) return;
    downloadCsv(rows);
  };

  const confirmRemove = async () => {
    if (!removeRow || !workspaceId) return;
    setRemoving(true);
    try {
      await apiClient.deleteEmailUnsubscribe(workspaceId, removeRow.id);
      toast.success("Email can receive campaigns again");
      setRemoveRow(null);
      await mutate();
    } catch (err) {
      toast.error(err?.message || "Failed to remove");
      throw err;
    } finally {
      setRemoving(false);
    }
  };

  return (
    <SettingsLayout activeSection="/settings/email-unsubscribes">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Unsubscribed emails"
            subtitle="Campaigns will not email these addresses. Event confirmations and reminders are not affected."
            canManage={canManage}
            action={
              <Button
                type="button"
                variant="outline"
                className="h-9 gap-1.5 rounded-lg px-4 text-sm"
                disabled={rows.length === 0}
                onClick={exportAll}
              >
                <Download className="h-4 w-4" />
                Export CSV
              </Button>
            }
          />

          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SettingsEntitySearch
              value={search}
              onChange={setSearch}
              placeholder="Search emails…"
              className="mb-0 w-full max-w-md"
            />
            {canManage ? (
              <form
                onSubmit={addEmail}
                className="flex min-w-0 shrink-0 items-center gap-2"
              >
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@example.com"
                  className="h-10 w-[220px] rounded-lg border-gray-200"
                />
                <Button
                  type="submit"
                  disabled={adding}
                  className="h-10 shrink-0 gap-1.5 rounded-lg px-4"
                >
                  <Plus className="h-4 w-4" />
                  {adding ? "Adding…" : "Add"}
                </Button>
              </form>
            ) : null}
          </div>

          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead>Email</SettingsEntityTableHead>
                <SettingsEntityTableHead className="w-[160px]">
                  Source
                </SettingsEntityTableHead>
                <SettingsEntityTableHead className="w-[180px]">
                  Unsubscribed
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
                      <span>Loading emails…</span>
                    </div>
                  }
                />
              ) : null}
              {!isLoading && rows.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No unsubscribed emails yet. Add an address to stop campaign
                  sends.
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading && rows.length > 0 && paginatedItems.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  {isSearching
                    ? "No emails match your search."
                    : "No emails on this page."}
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
                paginatedItems.map((row) => (
                  <TableRow
                    key={row.id}
                    className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                  >
                    <SettingsEntityTableCell>
                      <div className="truncate font-medium text-gray-900">
                        {row.email}
                      </div>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="w-[160px]">
                      <SourceBadge source={row.source} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="w-[180px] whitespace-nowrap tabular-nums">
                      {formatSettingsDateTime(row.unsubscribed_at)}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="w-[5.5rem] text-right">
                        <SettingsTableRowActions
                          onDelete={() => setRemoveRow(row)}
                          deleteLabel="Allow this email again"
                        />
                      </SettingsEntityTableCell>
                    ) : null}
                  </TableRow>
                ))}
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
            itemLabel="email"
          />
        </div>
      </TooltipProvider>

      <DeleteDialog
        open={Boolean(removeRow)}
        onOpenChange={(open) => {
          if (!open && !removing) setRemoveRow(null);
        }}
        onConfirm={confirmRemove}
        title="Allow this email again?"
        description={`“${removeRow?.email || "This address"}” will be removed from the suppression list and can be enrolled in campaigns again.`}
        confirmText={removing ? "Removing…" : "Allow again"}
        isLoading={removing}
      />
    </SettingsLayout>
  );
}

EmailUnsubscribesPage.getLayout = function getLayout(page) {
  return page;
};
