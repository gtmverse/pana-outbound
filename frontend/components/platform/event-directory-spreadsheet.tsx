// @ts-nocheck
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Loader2, Plus, Save, UploadCloud } from "lucide-react";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DEFAULT_PAGE_SIZE,
  TableListPagination,
} from "@/components/ui/table-list-pagination";
import { cn } from "@/lib/utils";
import CreateEventDirectoryDialog from "@/components/platform/create-event-directory-dialog";
import { issuesForRow, stampRowIssues } from "@/lib/platform/sheetRowIssues";
import {
  AUDIENCE_SEGMENT_OPTIONS,
  EVENT_FORMAT_OPTIONS,
  EVENT_INDUSTRY_OPTIONS,
  taxonomyChoices,
  EVENT_PRICE_BRACKET_OPTIONS,
} from "@/lib/platform/eventDirectoryOptions";


const STATUS_OPTIONS = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "archived", label: "Archived" },
];

const STATUS_STYLES = {
  published:
    "bg-emerald-50 text-emerald-800 border-emerald-200/80 focus:ring-emerald-300",
  draft: "bg-amber-50 text-amber-800 border-amber-200/80 focus:ring-amber-300",
  archived:
    "bg-slate-100 text-slate-600 border-slate-200/80 focus:ring-slate-300",
};

const COLUMN_WIDTHS = {
  name: "min-w-[240px] max-w-[320px]",
  status: "min-w-[120px] w-[120px]",
  event_dates_raw: "min-w-[160px]",
  location: "min-w-[130px]",
  industry: "min-w-[160px]",
  format: "min-w-[110px]",
  short_description: "min-w-[280px] max-w-[360px]",
  event_description: "min-w-[300px] max-w-[400px]",
};

const CELL_INPUT =
  "w-full border-0 bg-inherit px-2.5 py-2 text-[13px] leading-snug text-slate-800 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-violet-200/80 rounded-sm";

const CELL_TEXTAREA =
  "min-h-[2.5rem] w-full resize-y border-0 bg-inherit px-2.5 py-2 text-[13px] leading-relaxed text-slate-800 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-violet-200/80 rounded-sm";

function cellValue(row, key) {
  const val = row?.[key];
  return val == null ? "" : String(val);
}

function columnWidthClass(key) {
  return COLUMN_WIDTHS[key] || "min-w-[140px]";
}

/** Opaque row surface — sticky cells must not use translucent bg or scroll bleed shows through. */
function rowSurfaceBg({ isSelected, isDirty, isNew, rowIndex }) {
  if (isSelected) return { base: "bg-violet-50", hover: "group-hover:bg-violet-100" };
  if (isDirty) return { base: "bg-amber-50", hover: "group-hover:bg-amber-100" };
  if (isNew) return { base: "bg-emerald-50", hover: "group-hover:bg-emerald-100" };
  if (rowIndex % 2 === 1) {
    return { base: "bg-slate-50", hover: "group-hover:bg-slate-100" };
  }
  return { base: "bg-white", hover: "group-hover:bg-slate-50" };
}

function StatusSelect({ value, onChange, disabled }) {
  const status = value || "published";
  return (
    <select
      className={cn(
        "w-full cursor-pointer appearance-none rounded-md border px-2 py-1.5 text-xs font-medium focus:outline-none focus:ring-2",
        STATUS_STYLES[status] || STATUS_STYLES.published,
        disabled && "cursor-default opacity-80",
      )}
      value={status}
      disabled={disabled}
      onChange={onChange}
    >
      {STATUS_OPTIONS.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

function StatusBadge({ status }) {
  const s = status || "published";
  return (
    <span
      className={cn(
        "inline-flex rounded-md border px-2 py-0.5 text-xs font-medium capitalize",
        STATUS_STYLES[s],
      )}
    >
      {s}
    </span>
  );
}

export default function EventDirectorySpreadsheet({
  canEdit,
  search,
  statusFilter,
  filters = {},
  selectedIds,
  onSelectedIdsChange,
  refreshKey,
  onPushToWebflow,
  pushingWebflow,
  onEventCreated,
  onSheetChanged,
}) {
  const [rows, setRows] = useState([]);
  const [dirtyIds, setDirtyIds] = useState(new Set());
  const [deletedIds, setDeletedIds] = useState([]);
  const [saving, setSaving] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [requestedPageSize, setRequestedPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [rowErrors, setRowErrors] = useState([]);
  const [rowWarnings, setRowWarnings] = useState([]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, filters]);

  const swrKey = useMemo(
    () => [
      "platform-directory-sheet",
      search,
      statusFilter,
      filters,
      refreshKey,
      page,
      requestedPageSize,
    ],
    [search, statusFilter, filters, refreshKey, page, requestedPageSize],
  );

  const { data, isLoading, isValidating, mutate } = useSWR(swrKey, () =>
    apiClient.getEventDirectorySheet({
      search: search || undefined,
      status: statusFilter === "all" ? undefined : statusFilter,
      page,
      page_size: requestedPageSize,
      ...filters,
    }),
  );

  useEffect(() => {
    if (!data?.rows) return;
    setRows(data.rows.map((r) => ({ ...r })));
    setDirtyIds(new Set());
    setDeletedIds([]);
    setInitialized(true);
  }, [data]);

  const columns = data?.columns || [];
  const totalCount = data?.count ?? rows.length;
  const currentPage = data?.page ?? page;
  const pageSize = data?.page_size ?? requestedPageSize;
  const totalPages = data?.total_pages ?? 1;
  const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = Math.min(currentPage * pageSize, totalCount);

  const changePage = (nextPage) => {
    if (dirtyIds.size > 0 || deletedIds.length > 0) {
      toast.error("Save or discard changes before changing page");
      return;
    }
    setPage(nextPage);
    onSelectedIdsChange([]);
  };

  const changePageSize = (nextPageSize) => {
    if (dirtyIds.size > 0 || deletedIds.length > 0) {
      toast.error("Save or discard changes before changing page size");
      return;
    }
    setRequestedPageSize(nextPageSize);
    setPage(1);
    onSelectedIdsChange([]);
  };

  const markDirty = useCallback((id) => {
    setDirtyIds((prev) => new Set(prev).add(id));
  }, []);

  const updateCell = useCallback(
    (rowId, key, value) => {
      setRows((prev) =>
        prev.map((row) =>
          row.id === rowId ? { ...row, [key]: value } : row,
        ),
      );
      markDirty(rowId);
    },
    [markDirty],
  );

  const openCreateForm = () => setCreateOpen(true);

  const removeSelected = () => {
    if (selectedIds.length === 0) return;
    const toArchive = selectedIds.filter((id) => !String(id).startsWith("new-"));
    setDeletedIds((prev) => [...new Set([...prev, ...toArchive])]);
    setRows((prev) => prev.filter((r) => !selectedIds.includes(r.id)));
    onSelectedIdsChange([]);
  };

  const handleSave = async () => {
    if (!canEdit || (dirtyIds.size === 0 && deletedIds.length === 0)) return;
    setSaving(true);
    try {
      const creates = [];
      const updates = [];
      for (const row of rows) {
        if (!dirtyIds.has(row.id)) continue;
        const payload = { ...row };
        delete payload._isNew;
        if (row._isNew) {
          if (!payload.name?.trim()) continue;
          creates.push(payload);
        } else {
          updates.push(payload);
        }
      }
      const result = await apiClient.bulkSyncEventDirectorySheet({
        creates,
        updates,
        delete_ids: deletedIds,
      });
      setRowErrors(stampRowIssues(result.row_errors, creates, updates));
      setRowWarnings(stampRowIssues(result.row_warnings, creates, updates));
      toast.success(
        `Saved: ${result.created} created, ${result.updated} updated${
          result.archived ? `, ${result.archived} archived` : ""
        }`,
      );
      setDirtyIds(new Set());
      setDeletedIds([]);
      await mutate();
      onSheetChanged?.();
    } catch (e) {
      toast.error(e?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const toggleSelect = (id, checked) => {
    if (checked) {
      onSelectedIdsChange([...new Set([...selectedIds, id])]);
    } else {
      onSelectedIdsChange(selectedIds.filter((x) => x !== id));
    }
  };

  const allSelected =
    rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));

  const toggleSelectAll = (checked) => {
    if (checked) {
      onSelectedIdsChange(rows.map((r) => r.id));
    } else {
      onSelectedIdsChange([]);
    }
  };

  if (isLoading && !initialized) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-slate-200/80 bg-white py-20 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-violet-500" />
        <p className="text-sm text-slate-500">Loading event directory…</p>
      </div>
    );
  }

  const hasUnsaved = dirtyIds.size > 0 || deletedIds.length > 0;
  const nameStickyLeft = canEdit ? "left-[5.75rem]" : "left-12";
  const numStickyLeft = canEdit ? "left-11" : "left-0";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm">
      {/* Table */}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="bg-slate-50">
              {canEdit && (
                <th className="sticky left-0 top-0 z-50 w-11 border-b border-r border-slate-200 bg-slate-50 px-2 py-3">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(v) => toggleSelectAll(v === true)}
                    aria-label="Select all"
                  />
                </th>
              )}
              <th
                className={cn(
                  "sticky top-0 z-50 w-12 border-b border-r border-slate-200 bg-slate-50 px-2 py-3 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-400",
                  numStickyLeft,
                )}
              >
                #
              </th>
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={cn(
                    "sticky top-0 z-40 border-b border-slate-200 bg-slate-50 px-2 py-3 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500",
                    columnWidthClass(col.key),
                    col.key === "name" &&
                      cn(
                        "sticky",
                        nameStickyLeft,
                        "z-50 border-r border-slate-200 shadow-[4px_0_8px_-2px_rgba(15,23,42,0.12)]",
                      ),
                  )}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + (canEdit ? 2 : 1)}
                  className="px-6 py-16 text-center"
                >
                  <p className="text-sm font-medium text-slate-700">
                    No events found
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    Import a CSV/XLSX or add an event below to get started.
                  </p>
                </td>
              </tr>
            ) : (
              rows.map((row, rowIndex) => {
                const isDirty = dirtyIds.has(row.id);
                const isNew = row._isNew;
                const isSelected = selectedIds.includes(row.id);
                const rowBg = rowSurfaceBg({
                  isSelected,
                  isDirty,
                  isNew,
                  rowIndex,
                });
                const stickyCellBg = cn(rowBg.base, rowBg.hover);
                const issues = issuesForRow(rowIndex, rowErrors, rowWarnings, row.id);

                return (
                  <Fragment key={row.id}>
                  <tr
                    key={row.id}
                    className={cn("group transition-colors", rowBg.base, rowBg.hover)}
                  >
                    {canEdit && (
                      <td
                        className={cn(
                          "sticky left-0 z-30 border-b border-r border-slate-100 px-2 py-0 align-middle",
                          stickyCellBg,
                        )}
                      >
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(v) =>
                            toggleSelect(row.id, v === true)
                          }
                        />
                      </td>
                    )}
                    <td
                      className={cn(
                        "sticky z-30 border-b border-r border-slate-100 px-2 py-2 text-center align-middle text-xs tabular-nums text-slate-400",
                        numStickyLeft,
                        stickyCellBg,
                      )}
                    >
                      {(currentPage - 1) * pageSize + rowIndex + 1}
                    </td>
                    {columns.map((col) => {
                      const isName = col.key === "name";
                      const isStatus = col.key === "status";
                      const isLong =
                        col.key === "short_description" ||
                        col.key === "event_description" ||
                        col.key.includes("who_should");

                      const stickyCellBg = cn(rowBg.base, rowBg.hover);

                      if (!canEdit) {
                        return (
                          <td
                            key={col.key}
                            className={cn(
                              "border-b border-slate-100 px-2.5 py-2 align-middle",
                              columnWidthClass(col.key),
                              isName &&
                                cn(
                                  "sticky z-20 border-r border-slate-200 font-medium text-slate-900 shadow-[4px_0_8px_-2px_rgba(15,23,42,0.1)]",
                                  nameStickyLeft,
                                  stickyCellBg,
                                ),
                              isLong && "max-w-[360px]",
                            )}
                          >
                            {isStatus ? (
                              <StatusBadge status={row.status} />
                            ) : (
                              <span
                                className={cn(
                                  "block text-[13px] text-slate-700",
                                  isLong && "line-clamp-2",
                                  isName && "font-medium text-slate-900",
                                )}
                                title={cellValue(row, col.key)}
                              >
                                {cellValue(row, col.key) || (
                                  <span className="text-slate-300">—</span>
                                )}
                              </span>
                            )}
                          </td>
                        );
                      }

                      if (isStatus) {
                        return (
                          <td
                            key={col.key}
                            className="border-b border-slate-100 px-2 py-1.5 align-middle"
                          >
                            <StatusSelect
                              value={row.status}
                              onChange={(e) =>
                                updateCell(row.id, "status", e.target.value)
                              }
                            />
                          </td>
                        );
                      }

                      const dropdownOptions = taxonomyChoices(col.key);

                      if (dropdownOptions.length) {
                        const current = cellValue(row, col.key);
                        const known = dropdownOptions.some((opt) => opt.value === current);
                        return (
                          <td
                            key={col.key}
                            className={cn(
                              "border-b border-slate-100 px-2 py-1.5 align-middle",
                              columnWidthClass(col.key),
                            )}
                          >
                            <select
                              className={cn(
                                "w-full cursor-pointer appearance-none rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-200",
                              )}
                              value={known ? current : current ? `__custom__:${current}` : ""}
                              onChange={(e) => {
                                const v = e.target.value;
                                if (v.startsWith("__custom__:")) return;
                                updateCell(row.id, col.key, v);
                              }}
                            >
                              <option value="">—</option>
                              {!known && current ? (
                                <option value={`__custom__:${current}`}>
                                  {current}
                                </option>
                              ) : null}
                              {dropdownOptions.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </td>
                        );
                      }

                      return (
                        <td
                          key={col.key}
                          className={cn(
                            "border-b border-slate-100 p-0 align-middle",
                            columnWidthClass(col.key),
                            isName &&
                              cn(
                                "sticky z-20 border-r border-slate-200 shadow-[4px_0_8px_-2px_rgba(15,23,42,0.1)]",
                                nameStickyLeft,
                                stickyCellBg,
                              ),
                          )}
                        >
                          {isLong ? (
                            <textarea
                              className={CELL_TEXTAREA}
                              rows={2}
                              placeholder="—"
                              value={cellValue(row, col.key)}
                              onChange={(e) =>
                                updateCell(row.id, col.key, e.target.value)
                              }
                            />
                          ) : (
                            <input
                              className={cn(
                                CELL_INPUT,
                                isName && "font-medium",
                              )}
                              placeholder={isName ? "Event name" : "—"}
                              value={cellValue(row, col.key)}
                              onChange={(e) =>
                                updateCell(row.id, col.key, e.target.value)
                              }
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  {issues.errors.length || issues.warnings.length ? (
                    <tr>
                      <td colSpan={20} className="border-b border-slate-100 px-3 py-1 text-xs">
                        {issues.errors.map((message) => (
                          <div key={`e-${message}`} className="text-red-600">{message}</div>
                        ))}
                        {issues.warnings.map((message) => (
                          <div key={`w-${message}`} className="text-amber-700">{message}</div>
                        ))}
                      </td>
                    </tr>
                  ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={openCreateForm}
                className="h-8 border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add event
              </Button>
              {selectedIds.length > 0 && (
                <>
                  {onPushToWebflow && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-8 shadow-sm"
                      onClick={onPushToWebflow}
                      disabled={pushingWebflow}
                    >
                      {pushingWebflow ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <UploadCloud className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {pushingWebflow
                        ? "Pushing…"
                        : `Push to Webflow (${selectedIds.length})`}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 border-red-200 bg-white text-red-600 shadow-sm hover:bg-red-50"
                    onClick={removeSelected}
                  >
                    Remove selected ({selectedIds.length})
                  </Button>
                </>
              )}
              <Button
                size="sm"
                onClick={handleSave}
                disabled={saving || !hasUnsaved}
                className="h-8 bg-violet-600 shadow-sm hover:bg-violet-700"
              >
                {saving ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                )}
                Save changes
                {dirtyIds.size > 0 ? ` (${dirtyIds.size})` : ""}
              </Button>
            </>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          {hasUnsaved && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-800">
              Unsaved changes
            </span>
          )}
          <TableListPagination
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
            totalCount={totalCount}
            itemLabel={totalCount === 1 ? "event" : "events"}
            onPrevPage={() => changePage(Math.max(1, currentPage - 1))}
            onNextPage={() =>
              changePage(Math.min(totalPages, currentPage + 1))
            }
            prevDisabled={currentPage <= 1}
            nextDisabled={currentPage >= totalPages}
            loading={isValidating && initialized}
            pageSize={requestedPageSize}
            onPageSizeChange={changePageSize}
          />
        </div>
      </div>

      <CreateEventDirectoryDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => {
          mutate();
          onEventCreated?.();
          onSheetChanged?.();
        }}
      />
    </div>
  );
}
