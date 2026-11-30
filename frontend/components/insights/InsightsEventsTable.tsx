// @ts-nocheck
import { memo, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  Target,
  Wallet,
} from "lucide-react";
import { workspacePath } from "@/lib/workspacePath";
import { formatWorkspaceCurrency } from "@/lib/formatWorkspaceCurrency";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
} from "@/components/ui/table-list-pagination";


type Column = {
  id: string;
  label: string;
  numeric?: boolean;
  sortable?: boolean;
};

const COLUMNS: Column[] = [
  { id: "name", label: "Event", sortable: true },
  { id: "status", label: "Status", sortable: true },
  { id: "dates", label: "Dates", sortable: true },
  { id: "leads_count", label: "Leads", numeric: true, sortable: true },
  { id: "goal_pct", label: "Goal", numeric: true, sortable: true },
  { id: "pipeline", label: "Pipeline", numeric: true, sortable: true },
];

function formatDateRange(start, end) {
  if (!start && !end) return "—";
  const fmt = (v) => {
    if (!v) return "";
    try {
      return new Date(`${v}T12:00:00`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return v;
    }
  };
  if (start && end && start !== end) return `${fmt(start)} → ${fmt(end)}`;
  return fmt(start || end);
}

function InsightsEventsTable({ workspaceId, data, loading, currency = "USD" }) {
  const [sortKey, setSortKey] = useState("leads_count");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const rows = useMemo(() => data?.results || [], [data]);
  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      let va = a[sortKey];
      let vb = b[sortKey];
      if (sortKey === "dates") {
        va = a.start_date || "";
        vb = b.start_date || "";
      }
      if (sortKey === "name") {
        va = (a.name || "").toLowerCase();
        vb = (b.name || "").toLowerCase();
      }
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (va < vb) return sortDir === "asc" ? -1 : 1;
      if (va > vb) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
    return copy;
  }, [rows, sortKey, sortDir]);

  const totalCount = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [sortKey, sortDir, rows.length]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }, [sorted, currentPage, pageSize]);

  const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = Math.min(currentPage * pageSize, totalCount);

  const toggleSort = (id) => {
    if (id === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(id);
      setSortDir("desc");
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm">
      <div className="flex flex-col gap-2 border-b border-gray-100 bg-gradient-to-r from-slate-50/90 to-white px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight text-gray-900">
            <CalendarCheck2 className="w-4 h-4 text-primary" />
            Event performance
          </h3>
          <p className="mt-0.5 text-sm text-gray-500">
            Leads captured vs. goal, with expected pipeline per event.
          </p>
        </div>
      </div>

      {loading && !data ? (
        <div className="px-6 py-6 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-14 rounded-xl bg-gray-100 animate-pulse"
            />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="py-14 text-center px-6">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
            <CalendarCheck2 className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-gray-900">
            No events matched your filters
          </p>
          <p className="text-xs text-gray-500 mt-1">
            Try widening the date range or clearing the team/member filter.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 bg-gray-50/60">
              <tr>
                {COLUMNS.map((col) => (
                  <th
                    key={col.id}
                    className={`px-4 py-3 ${col.numeric ? "text-right" : "text-left"}`}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-900"
                        onClick={() => toggleSort(col.id)}
                      >
                        {col.label}
                        {sortKey === col.id ? (
                          sortDir === "asc" ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )
                        ) : null}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                ))}
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {paginated.map((row) => {
                const goal = row.goal_pct == null ? null : Number(row.goal_pct);
                const goalClass =
                  goal == null
                    ? "text-gray-400"
                    : goal >= 100
                      ? "text-emerald-600"
                      : goal >= 75
                        ? "text-amber-600"
                        : "text-gray-700";
                const href = workspaceId
                  ? workspacePath(workspaceId, `/${row.id}`)
                  : null;
                return (
                  <tr
                    key={row.id}
                    className="border-t border-gray-100 hover:bg-gray-50/80 transition-colors"
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-start flex-col gap-0.5 min-w-0">
                        <span className="text-sm font-semibold text-gray-900 truncate max-w-[260px]">
                          {row.name || "Untitled event"}
                        </span>
                        {row.team_name ? (
                          <span className="text-[11px] text-gray-500 truncate max-w-[260px]">
                            {row.team_name}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                          row.status === "completed"
                            ? "bg-gray-100 text-gray-600"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {(row.status || "active")
                          .replace("_", " ")
                          .replace(/^\w/, (c) => c.toUpperCase())}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-sm text-gray-600 whitespace-nowrap">
                      {formatDateRange(row.start_date, row.end_date)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-sm font-semibold tabular-nums text-gray-900">
                      {Number(row.leads_count || 0).toLocaleString()}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right text-sm tabular-nums ${goalClass}`}
                    >
                      {goal == null ? (
                        "—"
                      ) : (
                        <span className="inline-flex items-center justify-end gap-1">
                          <Target className="w-3 h-3" />
                          {goal}%
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right text-sm tabular-nums text-gray-900">
                      <span className="inline-flex items-center justify-end gap-1">
                        <Wallet className="w-3 h-3 text-gray-400" />
                        {formatWorkspaceCurrency(row.pipeline || 0, currency)}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {href ? (
                        <Link
                          href={href}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        >
                          Open
                          <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {totalCount > pageSize_OPTIONS[0] ? (
            <div className="border-t border-gray-100 px-6 py-4">
              <SettingsListPagination
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                totalCount={totalCount}
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setPage}
                pageSize={pageSize}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
                itemLabel="event"
              />
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

export default memo(InsightsEventsTable);
