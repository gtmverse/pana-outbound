import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import {
  AlertTriangle,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Search,
  Sun,
  X,
} from "lucide-react";
import {
  HiOutlineCalendarDays,
  HiOutlineClipboardDocumentList,
  HiOutlineClock,
  HiOutlineExclamationTriangle,
  HiOutlineSun,
} from "react-icons/hi2";

import apiClient from "@/lib/apiClient";
import { listEvents } from "@/lib/eventsService";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ModuleReportKpiCard,
  ModuleReportKpiGrid,
} from "@/components/reports/module-report-shell";
import {
  ModuleReportFilterDropdown,
  type ModuleReportFilterSelect,
} from "@/components/reports/module-report-header";

type Bucket = "all" | "current" | "upcoming" | "pending" | "overdue";
type RowBucket = "current" | "upcoming" | "pending";

type MyTasksLead = {
  id: string;
  slug?: string | null;
  name: string;
  company?: string | null;
  job_title?: string | null;
  email?: string | null;
  status?: string | null;
  event_name?: string | null;
};

type MyTaskRow = {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  due_date?: string | null;
  bucket: RowBucket;
  is_overdue: boolean;
  lead_name: string;
  lead: MyTasksLead | null;
  assignee?: { id: string; name: string; email: string } | null;
};

type MyTasksResponse = {
  bucket: Bucket;
  count: number;
  page: number;
  page_size: number;
  total_pages: number;
  has_next: boolean;
  has_previous: boolean;
  results: MyTaskRow[];
  summary: {
    leads_count: number;
    leads_with_open_tasks: number;
    tasks_count: number;
    current_count: number;
    upcoming_count: number;
    pending_count: number;
    overdue_count: number;
  };
  scope: { workspace_id: string; user_id: string; today: string };
};

interface LeadsMyTasksProps {
  workspaceId?: string;
  /** Rows per page requested from the API. */
  pageSize?: number;
}

/** URL query keys; kept distinct from the Contacts list's own filter keys. */
const QUERY_KEYS = {
  bucket: "bucket",
  priority: "priority",
  status: "task_status",
  eventId: "event_id",
  q: "q",
} as const;

const DEFAULT_BUCKET: Bucket = "all";

const BUCKET_OPTIONS: {
  value: Bucket;
  label: string;
  icon: typeof Sun;
  empty: string;
}[] = [
  {
    value: "all",
    label: "All timings",
    icon: ClipboardList,
    empty: "No open tasks on your leads.",
  },
  {
    value: "current",
    label: "Current (due today)",
    icon: Sun,
    empty: "Nothing due today on your leads.",
  },
  {
    value: "upcoming",
    label: "Upcoming",
    icon: CalendarClock,
    empty: "No scheduled tasks ahead on your leads.",
  },
  {
    value: "pending",
    label: "Pending",
    icon: Clock,
    empty: "No overdue or unscheduled tasks. You're clear.",
  },
  {
    value: "overdue",
    label: "Overdue",
    icon: AlertTriangle,
    empty: "Nothing overdue. Nice work.",
  },
];

const PRIORITY_OPTIONS = [
  { value: "all", label: "All priorities" },
  { value: "CRITICAL", label: "Critical" },
  { value: "HIGH", label: "High" },
  { value: "MEDIUM", label: "Medium" },
  { value: "LOW", label: "Low" },
];

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In progress" },
];

const PRIORITY_STYLES: Record<string, string> = {
  CRITICAL: "bg-red-50 text-red-700 border-red-200",
  HIGH: "bg-orange-50 text-orange-700 border-orange-200",
  MEDIUM: "bg-amber-50 text-amber-700 border-amber-200",
  LOW: "bg-gray-50 text-gray-600 border-gray-200",
};

const STATUS_LABELS: Record<string, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
};

function formatDue(iso?: string | null): string {
  if (!iso) return "No due date";
  try {
    const due = new Date(iso);
    const sameYear = due.getFullYear() === new Date().getFullYear();
    return due.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
    });
  } catch {
    return "No due date";
  }
}

function readQuery(
  query: Record<string, string | string[] | undefined>,
  key: string,
): string {
  const raw = query[key];
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw[0] ?? "";
  return "";
}

function parseBucket(raw: string): Bucket {
  return BUCKET_OPTIONS.some((o) => o.value === raw)
    ? (raw as Bucket)
    : DEFAULT_BUCKET;
}

export default function LeadsMyTasks({
  workspaceId,
  pageSize = 10,
}: LeadsMyTasksProps) {
  const router = useRouter();

  // Filters live in the URL so "back" from a lead's Tasks tab restores them.
  const bucket = parseBucket(readQuery(router.query, QUERY_KEYS.bucket));
  const priority = readQuery(router.query, QUERY_KEYS.priority) || "all";
  const status = readQuery(router.query, QUERY_KEYS.status) || "all";
  const eventId = readQuery(router.query, QUERY_KEYS.eventId) || "all";
  const q = readQuery(router.query, QUERY_KEYS.q);

  const [searchDraft, setSearchDraft] = useState(q);
  // Last search value this component wrote to the URL, so the URL->input sync
  // below never overwrites what the user is still typing.
  const pushedSearchRef = useRef(q);
  const [page, setPage] = useState(1);

  const setQueryParams = (patch: Record<string, string | undefined>) => {
    if (!router.isReady) return;
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(router.query)) {
      if (typeof v === "string") next[k] = v;
    }
    for (const [k, v] of Object.entries(patch)) {
      if (!v || v === "all") delete next[k];
      else next[k] = v;
    }
    void router.replace({ pathname: router.pathname, query: next }, undefined, {
      shallow: true,
      scroll: false,
    });
  };

  const setBucket = (value: Bucket) =>
    setQueryParams({
      [QUERY_KEYS.bucket]: value === DEFAULT_BUCKET ? undefined : value,
    });

  // Keep the input in sync when the URL changes (back/forward, clear filters).
  useEffect(() => {
    if (q !== pushedSearchRef.current) {
      pushedSearchRef.current = q;
      setSearchDraft(q);
    }
  }, [q]);

  // Debounce typing before it hits the URL (and therefore the API).
  useEffect(() => {
    if (searchDraft.trim() === q) return;
    const id = window.setTimeout(() => {
      pushedSearchRef.current = searchDraft.trim();
      setQueryParams({ [QUERY_KEYS.q]: searchDraft.trim() || undefined });
    }, 300);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDraft]);

  const filterKey = [bucket, priority, status, eventId, q].join("|");
  useEffect(() => {
    setPage(1);
  }, [filterKey]);

  // Each (filters, page) pair is its own request — SWR caches them separately,
  // so paging back to a visited page is instant.
  const { data, error, isLoading, isValidating } = useSWR<MyTasksResponse>(
    workspaceId
      ? ["leads-my-tasks", workspaceId, filterKey, page, pageSize]
      : null,
    // Non-null: the SWR key above is null unless workspaceId is set.
    () =>
      apiClient.getDashboardMyTasks(workspaceId as string, {
        bucket,
        page,
        pageSize,
        priority,
        status,
        eventId,
        q,
      }),
    { revalidateOnFocus: true, keepPreviousData: true },
  );

  const { data: eventsData } = useSWR(
    workspaceId ? `leads-my-tasks-events-${workspaceId}` : null,
    () => listEvents(workspaceId as string, { page_size: 500 }),
  );

  const eventOptions = useMemo(() => {
    const rows = Array.isArray(eventsData)
      ? eventsData
      : (eventsData as { results?: unknown[] } | undefined)?.results || [];
    return [
      { value: "all", label: "All events" },
      ...(rows as { id: string; name?: string }[]).map((ev) => ({
        value: String(ev.id),
        label: ev.name || "Event",
      })),
    ];
  }, [eventsData]);

  const filterSelects: ModuleReportFilterSelect[] = [
    {
      key: "bucket",
      label: "Timing",
      value: bucket,
      options: BUCKET_OPTIONS.map(({ value, label }) => ({ value, label })),
      onChange: (v) => setBucket(parseBucket(v)),
    },
    {
      key: "priority",
      label: "Priority",
      value: priority,
      options: PRIORITY_OPTIONS,
      onChange: (v) => setQueryParams({ [QUERY_KEYS.priority]: v }),
    },
    {
      key: "status",
      label: "Status",
      value: status,
      options: STATUS_OPTIONS,
      onChange: (v) => setQueryParams({ [QUERY_KEYS.status]: v }),
    },
    {
      key: "event_id",
      label: "Event",
      value: eventId,
      options: eventOptions,
      onChange: (v) => setQueryParams({ [QUERY_KEYS.eventId]: v }),
    },
  ];

  const hasActiveFilters =
    bucket !== DEFAULT_BUCKET ||
    priority !== "all" ||
    status !== "all" ||
    eventId !== "all" ||
    Boolean(q);
  // Filters other than timing: these change what the summary cards count.
  const hasNarrowingFilters =
    priority !== "all" || status !== "all" || eventId !== "all" || Boolean(q);

  const clearFilters = () => {
    setSearchDraft("");
    setQueryParams({
      [QUERY_KEYS.bucket]: undefined,
      [QUERY_KEYS.priority]: undefined,
      [QUERY_KEYS.status]: undefined,
      [QUERY_KEYS.eventId]: undefined,
      [QUERY_KEYS.q]: undefined,
    });
  };

  const summary = data?.summary;
  const kpis: {
    bucket: Bucket;
    label: string;
    value: number;
    icon: typeof HiOutlineSun;
    valueClassName?: string;
  }[] = [
    {
      bucket: "all",
      label: "Open tasks",
      value: summary?.tasks_count ?? 0,
      icon: HiOutlineClipboardDocumentList,
    },
    {
      bucket: "current",
      label: "Current (due today)",
      value: summary?.current_count ?? 0,
      icon: HiOutlineSun,
    },
    {
      bucket: "upcoming",
      label: "Upcoming",
      value: summary?.upcoming_count ?? 0,
      icon: HiOutlineCalendarDays,
    },
    {
      bucket: "pending",
      label: "Pending",
      value: summary?.pending_count ?? 0,
      icon: HiOutlineClock,
    },
    {
      bucket: "overdue",
      label: "Overdue",
      value: summary?.overdue_count ?? 0,
      icon: HiOutlineExclamationTriangle,
      valueClassName: (summary?.overdue_count ?? 0) > 0 ? "text-red-600" : "",
    },
  ];

  const rows = data?.results ?? [];
  const activeBucket = BUCKET_OPTIONS.find((o) => o.value === bucket)!;

  // Trust the server's echoed page: it clamps out-of-range requests.
  const currentPage = data?.page ?? page;
  const totalPages = data?.total_pages ?? 1;
  const totalCount = data?.count ?? 0;
  const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = rangeStart === 0 ? 0 : rangeStart + rows.length - 1;

  return (
    <div className="w-full min-w-0 space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search tasks or leads…"
            aria-label="Search tasks or leads"
            className="h-9 pl-9 pr-8 text-sm"
          />
          {searchDraft ? (
            <button
              type="button"
              onClick={() => setSearchDraft("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:text-gray-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        {filterSelects.map((f) => (
          <ModuleReportFilterDropdown key={f.key} filter={f} />
        ))}
        {hasActiveFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={clearFilters}
            className="h-9 gap-1 text-sm font-normal text-gray-500 hover:text-gray-900"
          >
            <X className="h-3.5 w-3.5" />
            Clear filters
          </Button>
        ) : null}
        {isValidating && data ? (
          <span className="text-xs text-gray-400">Updating…</span>
        ) : null}
      </div>

      <ModuleReportKpiGrid className="sm:grid-cols-3 xl:grid-cols-5">
        {kpis.map((kpi) => (
          <ModuleReportKpiCard
            key={kpi.bucket}
            label={kpi.label}
            icon={kpi.icon}
            value={isLoading && !data ? "—" : kpi.value.toLocaleString()}
            valueClassName={kpi.valueClassName}
            onClick={() => setBucket(kpi.bucket)}
            className={cn(
              kpi.bucket === bucket &&
                "border-primary/60 bg-primary/5 ring-1 ring-primary/30 hover:border-primary/60 hover:bg-primary/5",
            )}
          />
        ))}
      </ModuleReportKpiGrid>

      <div className="rounded-xl border border-gray-200/90 bg-white">
        <div className="flex min-w-0 items-center gap-2 border-b border-gray-100 px-4 py-3">
          <activeBucket.icon className="h-4 w-4 shrink-0 text-gray-400" />
          <h3 className="text-sm font-semibold text-gray-900">
            {bucket === "all" ? "All open tasks" : activeBucket.label}
          </h3>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium tabular-nums text-gray-600">
            {totalCount}
          </span>
        </div>

        {isLoading && !data ? (
          <div className="space-y-2 p-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-gray-100" />
            ))}
          </div>
        ) : error ? (
          <p className="py-10 text-center text-sm text-red-600">
            Could not load your tasks.
          </p>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-12 text-center">
            <activeBucket.icon className="mb-3 h-9 w-9 text-gray-300" />
            <p className="text-sm font-medium text-gray-700">
              {hasNarrowingFilters
                ? "No tasks match these filters."
                : activeBucket.empty}
            </p>
            <p className="mt-1 max-w-xs text-xs text-gray-400">
              Tasks on leads you captured or own, and tasks assigned to you, appear here.
              Completed tasks are hidden.
            </p>
            {hasNarrowingFilters ? (
              <Button
                variant="outline"
                size="sm"
                onClick={clearFilters}
                className="mt-4 h-8"
              >
                Clear filters
              </Button>
            ) : null}
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((row) => {
              const lead = row.lead;
              // Deep-link to the lead's Tasks tab rather than its overview, so the
              // click lands on the task itself.
              const href = lead
                ? workspacePath(workspaceId, `/leads/${lead.id}?tab=tasks`)
                : workspacePath(workspaceId, "/leads");
              return (
                <li key={row.id}>
                  <Link
                    href={href}
                    className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-gray-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="truncate text-sm font-semibold text-gray-900">
                          {row.lead_name}
                        </p>
                        <span className="text-gray-300">·</span>
                        <p className="truncate text-sm text-gray-900">
                          {row.title}
                        </p>
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            row.is_overdue ? "font-medium text-red-600" : ""
                          }`}
                        >
                          {row.is_overdue ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : (
                            <CalendarClock className="h-3 w-3 text-gray-400" />
                          )}
                          {row.is_overdue ? "Overdue · " : ""}
                          {formatDue(row.due_date)}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                            PRIORITY_STYLES[row.priority] || PRIORITY_STYLES.LOW
                          }`}
                        >
                          {row.priority}
                        </span>
                        <span className="text-gray-400">
                          {STATUS_LABELS[row.status] || row.status}
                        </span>
                        {lead?.event_name ? (
                          <span className="truncate text-gray-400">
                            · {lead.event_name}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-gray-300 group-hover:text-primary" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        {!error && totalPages > 1 ? (
          <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-4 py-3">
            <p className="text-xs tabular-nums text-gray-500">
              {rangeStart}–{rangeEnd} of {totalCount}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={!data?.has_previous}
                aria-label="Previous page"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 text-gray-600 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-1 text-xs tabular-nums text-gray-500">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={!data?.has_next}
                aria-label="Next page"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 text-gray-600 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
