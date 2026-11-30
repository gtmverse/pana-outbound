// @ts-nocheck
import { memo, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Users,
  MousePointerClick,
  Eye,
  Download,
  ScanLine,
  UserCheck2,
} from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";

type Col = {
  id: string;
  label: string;
  numeric?: boolean;
  sortable?: boolean;
};

const COLUMNS: Col[] = [
  { id: "name", label: "Member", sortable: true },
  { id: "role", label: "Role", sortable: true },
  { id: "team_name", label: "Team", sortable: true },
  { id: "leads_count", label: "Leads", numeric: true, sortable: true },
  { id: "views_count", label: "Views", numeric: true, sortable: true },
  { id: "scans_count", label: "Scans", numeric: true, sortable: true },
  {
    id: "downloads_count",
    label: "Downloads",
    numeric: true,
    sortable: true,
  },
  { id: "taps_count", label: "Taps", numeric: true, sortable: true },
  { id: "last_seen", label: "Last seen", sortable: true },
];

function formatRelative(iso) {
  if (!iso) return "—";
  try {
    const date = new Date(iso);
    const diff = (Date.now() - date.getTime()) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    if (diff < 86400 * 30)
      return `${Math.floor(diff / 86400)}d ago`;
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

function prettyRole(role) {
  if (!role) return "Member";
  return String(role)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function InsightsMembersTable({ data, loading }) {
  const [sortKey, setSortKey] = useState("total_count");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [engagedOnly, setEngagedOnly] = useState(false);

  const rows = useMemo(() => {
    const base = data?.results || [];
    return engagedOnly ? base.filter((r) => r.engaged) : base;
  }, [data, engagedOnly]);

  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      let va = a[sortKey];
      let vb = b[sortKey];
      if (sortKey === "name" || sortKey === "role" || sortKey === "team_name") {
        va = (va || "").toString().toLowerCase();
        vb = (vb || "").toString().toLowerCase();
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

  const toggleSort = (id) => {
    if (id === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(id);
      setSortDir("desc");
    }
  };

  const engagedCount = (data?.results || []).filter((r) => r.engaged).length;
  const totalCount = (data?.results || []).length;

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-gray-100 bg-gradient-to-r from-slate-50/90 to-white px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight text-gray-900">
            <Users className="w-4 h-4 text-primary" />
            Member usage
          </h3>
          <p className="mt-0.5 text-sm text-gray-500">
            Per-person activity across leads, views, scans, downloads and link
            taps.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
            <UserCheck2 className="w-3 h-3" />
            {engagedCount}/{totalCount} engaged
          </span>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-primary"
              checked={engagedOnly}
              onChange={(e) => setEngagedOnly(e.target.checked)}
            />
            Engaged only
          </label>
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
      ) : sorted.length === 0 ? (
        <div className="py-14 text-center px-6">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
            <Users className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-gray-900">
            No members matched your filters
          </p>
          <p className="text-xs text-gray-500 mt-1">
            Try clearing the team/member filter or toggling "Engaged only" off.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1024px] text-sm">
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
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr
                  key={row.user_id}
                  className="border-t border-gray-100 hover:bg-gray-50/80 transition-colors"
                >
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        name={row.name}
                        email={row.email}
                        src={row.avatar_url}
                        toneSeed={row.email || row.name}
                        size="lg"
                        className="h-9 w-9 shrink-0 ring-1 ring-gray-200"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-gray-900 truncate max-w-[180px]">
                            {row.name}
                          </span>
                          {row.engaged ? (
                            <span className="inline-flex items-center rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                              Active
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-500">
                              Idle
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-gray-500 truncate block max-w-[220px]">
                          {row.email}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-sm text-gray-700 whitespace-nowrap">
                    {prettyRole(row.role)}
                  </td>
                  <td className="px-4 py-3.5 text-sm text-gray-700 whitespace-nowrap">
                    {row.team_name || (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm font-semibold tabular-nums text-gray-900">
                    {Number(row.leads_count || 0).toLocaleString()}
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm tabular-nums text-gray-700">
                    <span className="inline-flex items-center justify-end gap-1">
                      <Eye className="w-3 h-3 text-gray-400" />
                      {Number(row.views_count || 0).toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm tabular-nums text-gray-700">
                    <span className="inline-flex items-center justify-end gap-1">
                      <ScanLine className="w-3 h-3 text-gray-400" />
                      {Number(row.scans_count || 0).toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm tabular-nums text-gray-700">
                    <span className="inline-flex items-center justify-end gap-1">
                      <Download className="w-3 h-3 text-gray-400" />
                      {Number(row.downloads_count || 0).toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm tabular-nums text-gray-700">
                    <span className="inline-flex items-center justify-end gap-1">
                      <MousePointerClick className="w-3 h-3 text-gray-400" />
                      {Number(row.taps_count || 0).toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-sm text-gray-600 whitespace-nowrap">
                    {formatRelative(row.last_seen)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default memo(InsightsMembersTable);
