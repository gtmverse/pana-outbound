// @ts-nocheck
import { memo, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Eye,
  ScanLine,
  Download,
  MousePointerClick,
  UserPlus,
  StickyNote,
  ArrowRightLeft,
  ClipboardList,
} from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
} from "@/components/ui/table-list-pagination";


const TYPE_META = {
  "card.view": {
    icon: Eye,
    tint: "bg-sky-50 text-sky-600",
    label: "View",
  },
  "card.scan": {
    icon: ScanLine,
    tint: "bg-indigo-50 text-indigo-600",
    label: "Scan",
  },
  "card.contact_download": {
    icon: Download,
    tint: "bg-emerald-50 text-emerald-600",
    label: "Contact",
  },
  "card.link_tap": {
    icon: MousePointerClick,
    tint: "bg-fuchsia-50 text-fuchsia-600",
    label: "Link tap",
  },
  "lead.created": {
    icon: UserPlus,
    tint: "bg-primary/10 text-primary",
    label: "New lead",
  },
  "lead.status_changed": {
    icon: ArrowRightLeft,
    tint: "bg-amber-50 text-amber-600",
    label: "Status",
  },
  "lead.note_added": {
    icon: StickyNote,
    tint: "bg-slate-100 text-slate-600",
    label: "Note",
  },
};

const FILTERS = [
  { id: "all", label: "All" },
  { id: "lead", label: "Leads" },
  { id: "card.view", label: "Views" },
  { id: "card.scan", label: "Scans" },
  { id: "card.contact_download", label: "Downloads" },
  { id: "card.link_tap", label: "Taps" },
];

function metaFor(type) {
  if (TYPE_META[type]) return TYPE_META[type];
  if (type && type.startsWith("lead."))
    return {
      icon: ClipboardList,
      tint: "bg-gray-100 text-gray-600",
      label: "Lead",
    };
  return {
    icon: Activity,
    tint: "bg-gray-100 text-gray-600",
    label: type || "Event",
  };
}

function formatRelative(iso) {
  if (!iso) return "";
  try {
    const date = new Date(iso);
    const diff = (Date.now() - date.getTime()) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

function InsightsActivityFeed({ data, loading }) {
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const events = data?.results || [];

  const filtered = useMemo(() => {
    if (filter === "all") return events;
    if (filter === "lead")
      return events.filter((e) => (e.type || "").startsWith("lead."));
    return events.filter((e) => e.type === filter);
  }, [events, filter]);

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [filter]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = Math.min(currentPage * pageSize, totalCount);

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-gray-100 bg-gradient-to-r from-slate-50/90 to-white px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight text-gray-900">
            <Activity className="w-4 h-4 text-primary" />
            Recent activity
          </h3>
          <p className="mt-0.5 text-sm text-gray-500">
            Lead updates and card interactions across your workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-primary/10 text-primary ring-1 ring-primary/30"
                    : "bg-gray-50 text-gray-600 hover:bg-gray-100"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-6 py-5">
        {loading && !data ? (
          <div className="space-y-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-14 rounded-xl bg-gray-100 animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
              <Activity className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-gray-900">
              Nothing to show for this filter
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Try switching the filter chip or expanding the date range.
            </p>
          </div>
        ) : (
          <>
            <ol className="relative space-y-4 before:absolute before:left-[19px] before:top-2 before:bottom-2 before:w-px before:bg-gray-100">
              {paginated.map((ev, i) => {
                const meta = metaFor(ev.type);
                const Icon = meta.icon;
                return (
                  <li
                    key={`${ev.type}-${ev.at}-${i}`}
                    className="relative flex items-start gap-3 pl-0"
                  >
                  <span
                    className={`relative z-10 flex h-10 w-10 items-center justify-center rounded-full ring-4 ring-white ${meta.tint}`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-gray-900 truncate max-w-[260px]">
                        {ev.title}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-500">
                        {meta.label}
                      </span>
                      <span className="ml-auto text-[11px] text-gray-400 whitespace-nowrap">
                        {formatRelative(ev.at)}
                      </span>
                    </div>
                    {ev.subtitle ? (
                      <p className="mt-0.5 text-xs text-gray-500 truncate">
                        {ev.subtitle}
                      </p>
                    ) : null}
                    {ev.user ? (
                      <div className="mt-1.5 inline-flex items-center gap-2 text-[11px] text-gray-500">
                        <UserAvatar
                          name={ev.user.name}
                          email={ev.user.email}
                          src={ev.user.avatar_url}
                          toneSeed={ev.user.email || ev.user.name}
                          size="xs"
                          className="h-5 w-5 shrink-0 text-[9px] ring-1 ring-gray-200"
                        />
                        <span className="truncate max-w-[220px]">
                          {ev.user.name}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </li>
                );
              })}
            </ol>
            {totalCount > pageSize_OPTIONS[0] ? (
              <div className="mt-6 border-t border-gray-100 pt-4">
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
                  itemLabel="activity"
                />
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

export default memo(InsightsActivityFeed);
