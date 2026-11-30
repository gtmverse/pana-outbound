import { useMemo, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import {
  ChevronDown,
  Trophy,
  ExternalLink,
  Building2,
  Mail,
  Calendar,
  Users,
} from "lucide-react";

import apiClient from "@/lib/apiClient";
import {
  normalizeEventsList,
  useDashboardActiveEvents,
} from "@/lib/useDashboardActiveEvents";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useOptionalDashboardFilters } from "@/contexts/DashboardFiltersContext";
import { useOptionalInsightsFilters } from "@/contexts/InsightsFiltersContext";
import { resolveDashboardRange } from "@/lib/dashboardDateRange";
import { workspacePath } from "@/lib/workspacePath";

type Metric = "leads" | "scans" | "total";

type PerformerRow = {
  user_id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  role: string;
  leads_count: number;
  scans_count: number;
  total_count?: number;
};

type TopPerformersResponse = {
  metric: string;
  limit: number;
  results: PerformerRow[];
  total: number;
  scope: {
    event_id: string;
    event_name: string | null;
    start: string;
    end: string;
  };
};

type LeadRow = {
  id: string;
  slug?: string | null;
  display_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  company?: string | null;
  job_title?: string | null;
  source?: string | null;
  status?: string | null;
  lead_score?: number | null;
  captured_at?: string | null;
  event?: { id?: string; name?: string } | null;
  event_name?: string | null;
};

interface DashboardTopPerformersProps {
  workspaceId?: string;
  rangeStartStr?: string;
  rangeEndStr?: string;
}

const METRIC_LABELS: Record<Metric, string> = {
  leads: "Leads",
  scans: "Scans",
  total: "Total activity",
};

const METRIC_DESCRIPTIONS: Record<Metric, string> = {
  leads: "Leads captured in this period",
  scans: "Business card scans in this period",
  total: "Leads captured plus card scans",
};

const BAR_PALETTE = [
  "bg-emerald-200",
  "bg-violet-200",
  "bg-sky-200",
  "bg-rose-200",
  "bg-amber-200",
  "bg-indigo-200",
  "bg-teal-200",
  "bg-pink-200",
  "bg-lime-200",
  "bg-fuchsia-200",
];

const METRIC_OPTIONS: Metric[] = ["leads", "scans", "total"];

const SOURCE_LABELS: Record<string, string> = {
  qr: "QR scan",
  ocr: "Badge",
  manual: "Manual",
  crm: "CRM sync",
  demo_booking: "Demo booking",
  csv: "CSV",
  business_card: "Business card",
};

function valueFor(row: PerformerRow, metric: Metric): number {
  if (metric === "leads") return row.leads_count;
  if (metric === "scans") return row.scans_count;
  return row.total_count ?? row.leads_count + row.scans_count;
}

function leadName(l: LeadRow): string {
  return (
    l.display_name ||
    [l.first_name, l.last_name].filter(Boolean).join(" ") ||
    l.email ||
    "Unknown"
  );
}

function formatDate(s?: string | null): string {
  if (!s) return "—";
  try {
    return new Date(s).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return s;
  }
}

function formatRangeLabel(start?: string, end?: string): string {
  if (!start || !end) return "";
  try {
    const s = new Date(`${start}T12:00:00`);
    const e = new Date(`${end}T12:00:00`);
    const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
    return `${s.toLocaleDateString("en-US", opts)} – ${e.toLocaleDateString("en-US", opts)}`;
  } catch {
    return "";
  }
}

function TopPerformersBody({
  workspaceId,
  rangeStartStr,
  rangeEndStr,
  pageEventId,
}: {
  workspaceId?: string;
  rangeStartStr: string;
  rangeEndStr: string;
  /** Event chosen in the page header filter. When set, the card follows it and hides its own picker. */
  pageEventId?: string;
}) {
  const [metric, setMetric] = useState<Metric>("leads");
  const [localEventId, setEventId] = useState<string>("all");
  const followsPageFilter = pageEventId != null;
  const eventId = pageEventId ?? localEventId;
  const [selected, setSelected] = useState<PerformerRow | null>(null);

  // The event list only feeds this card's own picker, so skip it when the page filter drives the card.
  const { data: eventsPayload } = useDashboardActiveEvents(
    followsPageFilter ? undefined : workspaceId,
  );

  const eventsList: any[] = normalizeEventsList(eventsPayload);

  const sortedEvents = useMemo(
    () =>
      [...eventsList].sort((a, b) => {
        const da = a.start_date || "";
        const db = b.start_date || "";
        if (da !== db) return String(db).localeCompare(String(da));
        return String(a.name || "").localeCompare(String(b.name || ""));
      }),
    [eventsList],
  );

  const selectedEventName = useMemo(() => {
    if (eventId === "all") return "All events";
    return (
      sortedEvents.find((ev) => String(ev.id) === String(eventId))?.name ||
      "Event"
    );
  }, [eventId, sortedEvents]);

  const swrKey =
    workspaceId && rangeStartStr && rangeEndStr
      ? [
          "dashboard-top-performers",
          workspaceId,
          rangeStartStr,
          rangeEndStr,
          eventId,
          metric,
        ]
      : null;

  const { data, error, isLoading } = useSWR<TopPerformersResponse>(
    swrKey,
    () =>
      apiClient.getDashboardTopPerformers(workspaceId, {
        start: rangeStartStr,
        end: rangeEndStr,
        eventId,
        metric,
        limit: 10,
      }),
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const rows = data?.results ?? [];
  const scopeEventName = data?.scope?.event_name || null;
  const scopeLabel =
    eventId === "all" || !scopeEventName ? "All events" : scopeEventName;
  const rangeLabel = formatRangeLabel(rangeStartStr, rangeEndStr);

  const maxValue = useMemo(() => {
    if (!rows.length) return 0;
    return rows.reduce((max, r) => {
      const v = valueFor(r, metric);
      return v > max ? v : max;
    }, 0);
  }, [rows, metric]);

  return (
    <div className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-6">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Trophy className="w-5 h-5 text-primary" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-base font-semibold text-gray-900">
                Top performers
              </h3>
              <span className="text-gray-400 text-sm">:</span>
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-sm font-medium text-primary hover:bg-primary/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30">
                  <span>{METRIC_LABELS[metric]}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-[180px]">
                  {METRIC_OPTIONS.map((m) => (
                    <DropdownMenuItem
                      key={m}
                      onSelect={() => setMetric(m)}
                      className={`flex flex-col items-start gap-0.5 ${
                        metric === m ? "bg-primary/5 text-primary" : ""
                      }`}
                    >
                      <span className="text-sm font-medium">
                        {METRIC_LABELS[m]}
                      </span>
                      <span className="text-xs text-gray-500">
                        {METRIC_DESCRIPTIONS[m]}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <p className="mt-0.5 text-xs text-gray-500 flex items-center flex-wrap gap-x-2 gap-y-0.5">
              <span className="inline-flex items-center gap-1">
                <Users className="w-3 h-3" />
                Ranked by {METRIC_LABELS[metric].toLowerCase()} across
              </span>
              <span className="font-medium text-gray-700 truncate max-w-[240px]">
                {scopeLabel}
              </span>
              {rangeLabel ? (
                <>
                  <span className="text-gray-300">·</span>
                  <span>{rangeLabel}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        {followsPageFilter ? null : (
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center justify-between gap-2 min-w-[180px] max-w-[260px] rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30">
              <span className="truncate">{selectedEventName}</span>
              <ChevronDown className="w-4 h-4 text-gray-500 flex-shrink-0" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 max-h-72 overflow-y-auto"
            >
              <DropdownMenuItem
                onSelect={() => setEventId("all")}
                className={`cursor-pointer ${
                  eventId === "all" ? "bg-primary/5 text-primary" : ""
                }`}
              >
                All events
              </DropdownMenuItem>
              {sortedEvents.length > 0 ? <DropdownMenuSeparator /> : null}
              {sortedEvents.map((ev) => {
                const id = String(ev.id);
                const active = id === eventId;
                return (
                  <DropdownMenuItem
                    key={id}
                    onSelect={() => setEventId(id)}
                    className={`cursor-pointer ${
                      active ? "bg-primary/5 text-primary" : ""
                    }`}
                  >
                    <span className="truncate">
                      {ev.name || "Untitled event"}
                    </span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        )}
      </div>

      {isLoading && !data ? (
        <div className="flex items-end justify-start gap-4 h-56 pb-10">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div
              key={i}
              className="w-20 bg-gray-100 rounded-t-2xl animate-pulse"
              style={{ height: `${40 + ((i * 47) % 60)}%` }}
            />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <p className="text-sm text-gray-600">
            Couldn&apos;t load top performers right now.
          </p>
          <p className="text-xs text-gray-400 mt-1">
            Try refreshing the page.
          </p>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <Trophy className="w-10 h-10 text-gray-300 mb-3" />
          <p className="text-sm text-gray-600 font-medium">No activity yet</p>
          <p className="text-xs text-gray-400 mt-1 max-w-sm">
            Leads captured and card scans in this period will rank your team
            here. Try selecting a different event or date range.
          </p>
        </div>
      ) : (
        <BarChart
          rows={rows}
          metric={metric}
          maxValue={maxValue}
          onSelect={(r) => setSelected(r)}
        />
      )}

      <PerformerLeadsDialog
        open={!!selected}
        onOpenChange={(open) => !open && setSelected(null)}
        performer={selected}
        workspaceId={workspaceId}
        eventId={eventId}
        scopeLabel={scopeLabel}
      />
    </div>
  );
}

/**
 * Date range resolution (never uses useDashboardFilters — safe on Insights where
 * there is no DashboardFiltersProvider):
 * 1) non-empty props from parent
 * 2) InsightsFiltersContext
 * 3) DashboardFiltersContext
 * 4) default last-30 preset
 */
export default function DashboardTopPerformers({
  workspaceId,
  rangeStartStr: rangeStartProp,
  rangeEndStr: rangeEndProp,
}: DashboardTopPerformersProps) {
  const dashboard = useOptionalDashboardFilters();
  const insights = useOptionalInsightsFilters();
  const fallback = resolveDashboardRange("last30", "", "");

  const startFromProp =
    typeof rangeStartProp === "string" && rangeStartProp.length > 0
      ? rangeStartProp
      : undefined;
  const endFromProp =
    typeof rangeEndProp === "string" && rangeEndProp.length > 0
      ? rangeEndProp
      : undefined;

  const rangeStartStr =
    startFromProp ??
    insights?.rangeStartStr ??
    dashboard?.rangeStartStr ??
    fallback.rangeStartStr;
  const rangeEndStr =
    endFromProp ??
    insights?.rangeEndStr ??
    dashboard?.rangeEndStr ??
    fallback.rangeEndStr;

  // Same precedence as the date range: Insights header, then Dashboard header.
  const pageEventId = insights?.eventId ?? dashboard?.eventId;

  return (
    <TopPerformersBody
      workspaceId={workspaceId}
      rangeStartStr={rangeStartStr}
      rangeEndStr={rangeEndStr}
      pageEventId={pageEventId}
    />
  );
}

function BarChart({
  rows,
  metric,
  maxValue,
  onSelect,
}: {
  rows: PerformerRow[];
  metric: Metric;
  maxValue: number;
  onSelect: (row: PerformerRow) => void;
}) {
  const CHART_HEIGHT = 240;
  const MIN_BAR_HEIGHT = 72;

  return (
    <div className="pt-6 overflow-x-auto">
      <div
        className="flex items-end justify-start gap-5 min-w-max"
        style={{ height: CHART_HEIGHT }}
      >
        {rows.map((row, index) => {
          const value = valueFor(row, metric);
          const ratio = maxValue > 0 ? value / maxValue : 0;
          const height = Math.max(
            MIN_BAR_HEIGHT,
            Math.round(ratio * CHART_HEIGHT),
          );
          const barClass = BAR_PALETTE[index % BAR_PALETTE.length]!;
          return (
            <button
              key={row.user_id}
              type="button"
              onClick={() => onSelect(row)}
              className="group flex flex-col items-center justify-end w-20 focus:outline-none"
              aria-label={`View leads by ${row.name}`}
              title={`View leads by ${row.name}`}
            >
              <span className="text-xs font-semibold text-gray-700 tabular-nums mb-1.5">
                {value}
              </span>
              <div
                className={`relative w-20 rounded-t-2xl transition-transform group-hover:-translate-y-0.5 group-focus-visible:ring-2 group-focus-visible:ring-primary/40 ${barClass}`}
                style={{ height }}
              >
                <div className="absolute left-1/2 -translate-x-1/2 -bottom-5">
                  <div className="rounded-full ring-2 ring-white shadow-sm">
                    <UserAvatar
                      name={row.name || undefined}
                      email={row.email || undefined}
                      src={row.avatar_url || undefined}
                      toneSeed={row.email || row.name || undefined}
                      size="lg"
                    />
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex items-start justify-start gap-5 mt-8 min-w-max">
        {rows.map((row) => (
          <div
            key={`${row.user_id}-label`}
            className="flex flex-col items-center w-20 text-center"
          >
            <p
              className="text-xs font-medium text-gray-800 truncate max-w-[80px] w-full"
              title={row.name}
            >
              {row.name}
            </p>
            <p className="text-[11px] text-gray-500 tabular-nums mt-0.5">
              {row.leads_count}&nbsp;leads · {row.scans_count}&nbsp;scans
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function PerformerLeadsDialog({
  open,
  onOpenChange,
  performer,
  workspaceId,
  eventId,
  scopeLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  performer: PerformerRow | null;
  workspaceId?: string;
  eventId: string;
  scopeLabel: string;
}) {
  const { data, isLoading, error } = useSWR<{
    results?: LeadRow[];
    data?: LeadRow[];
  }>(
    open && performer && workspaceId
      ? [
          "performer-workspace-leads",
          workspaceId,
          eventId,
          performer.user_id,
        ]
      : null,
    () => {
      const params = new URLSearchParams();
      params.set("captured_by", performer!.user_id);
      params.set("page_size", "200");
      if (eventId && eventId !== "all") params.set("event_id", eventId);
      return apiClient.get(
        `/v1/${workspaceId}/leads/?${params.toString()}`,
      );
    },
    { revalidateOnFocus: false },
  );

  const leads: LeadRow[] = useMemo(() => {
    if (!data) return [];
    if (Array.isArray(data)) return data as unknown as LeadRow[];
    return data.results ?? data.data ?? [];
  }, [data]);

  const scopedLeadsCount = performer?.leads_count ?? 0;
  const scansCount = performer?.scans_count ?? 0;
  const allLeadsHref = workspaceId
    ? eventId && eventId !== "all"
      ? `${workspacePath(workspaceId, `/${eventId}`)}?tab=leads`
      : workspacePath(workspaceId, "/leads")
    : "#";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden gap-0 flex flex-col h-[80vh] max-h-[720px]">
        <DialogHeader className="relative px-8 pt-8 pb-7 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent border-b border-gray-100 space-y-0 flex-shrink-0">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{
              backgroundImage:
                "radial-gradient(circle at 0% 0%, rgba(99,102,241,0.08), transparent 40%), radial-gradient(circle at 100% 0%, rgba(14,165,233,0.08), transparent 40%)",
            }}
          />
          <div className="relative flex items-start gap-5">
            <div className="rounded-full ring-4 ring-white shadow-sm flex-shrink-0">
              <UserAvatar
                name={performer?.name || undefined}
                email={performer?.email || undefined}
                src={performer?.avatar_url || undefined}
                toneSeed={performer?.email || performer?.name || undefined}
                size="2xl"
              />
            </div>
            <div className="min-w-0 flex-1 pt-1 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/80 backdrop-blur px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-primary border border-primary/20">
                <Trophy className="w-3 h-3" />
                Top performer
              </div>
              <DialogTitle className="text-xl font-semibold text-gray-900 leading-tight truncate">
                {performer?.name || "Team member"}
              </DialogTitle>
              {performer?.email ? (
                <p className="text-sm text-gray-500 truncate inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                  <span className="truncate">{performer.email}</span>
                </p>
              ) : null}
              <p className="text-xs text-gray-500 truncate pt-0.5">
                Scope:{" "}
                <span className="font-medium text-gray-700">{scopeLabel}</span>
              </p>
            </div>
          </div>

          <div className="relative grid grid-cols-2 gap-3 mt-7">
            <StatTile
              label="Leads captured"
              value={scopedLeadsCount}
              tone="primary"
              icon={<UserPlusIcon />}
            />
            <StatTile
              label="Card scans"
              value={scansCount}
              tone="sky"
              icon={<QrCodeIcon />}
            />
          </div>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto">
          {isLoading ? (
            <div className="px-8 py-6 space-y-3">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-xl bg-gray-100 animate-pulse"
                />
              ))}
            </div>
          ) : error ? (
            <div className="h-full flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mx-auto h-12 w-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center mb-4">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="w-5 h-5"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </div>
              <p className="text-sm text-gray-900 font-semibold">
                Couldn&apos;t load this member&apos;s leads
              </p>
              <p className="text-xs text-gray-500 mt-1">
                Try closing this dialog and opening it again.
              </p>
            </div>
          ) : leads.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mx-auto h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
                <UserPlusIcon />
              </div>
              <p className="text-sm text-gray-900 font-semibold">
                No leads captured yet
              </p>
              <p className="text-xs text-gray-500 mt-1.5 max-w-sm">
                Leads added by {performer?.name || "this member"} in this scope
                will appear here.
              </p>
            </div>
          ) : (
            <div className="px-2 py-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <colgroup>
                  <col className="w-[42%]" />
                  <col className="w-[26%]" />
                  <col className="w-[14%]" />
                  <col className="w-[18%]" />
                </colgroup>
                <thead className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="text-left px-6 pb-3 pt-2">Lead</th>
                    <th className="text-left px-3 pb-3 pt-2">Company</th>
                    <th className="text-left px-3 pb-3 pt-2">Source</th>
                    <th className="text-left px-3 pb-3 pt-2">Captured</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((lead) => {
                    const name = leadName(lead);
                    const eventName =
                      lead.event?.name || lead.event_name || null;
                    return (
                      <tr
                        key={lead.id}
                        className="border-t border-gray-100"
                      >
                        <td className="px-6 py-3.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar
                              name={name}
                              email={lead.email || undefined}
                              toneSeed={lead.email || name}
                              size="md"
                              className="flex-shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900 truncate">
                                {name}
                              </p>
                              <p className="text-xs text-gray-500 truncate mt-0.5">
                                {lead.email ||
                                  eventName ||
                                  "—"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          {lead.company ? (
                            <div className="flex items-center gap-1.5 text-sm text-gray-700 min-w-0">
                              <Building2 className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                              <span className="truncate" title={lead.company}>
                                {lead.company}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700 whitespace-nowrap">
                            {SOURCE_LABELS[lead.source || ""] ||
                              lead.source ||
                              "—"}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-sm text-gray-600 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-gray-400" />
                            {formatDate(lead.captured_at)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-6 py-3.5 border-t border-gray-100 bg-gray-50/80 flex-shrink-0">
          <p className="text-xs text-gray-500">
            {leads.length > 0
              ? `Showing ${leads.length} ${leads.length === 1 ? "lead" : "leads"}`
              : "No leads to display"}
          </p>
          <Link
            href={allLeadsHref}
            className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
          >
            Open leads
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StatTile({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value: number;
  tone: "primary" | "sky";
  icon: React.ReactNode;
}) {
  const toneClasses =
    tone === "primary"
      ? "bg-primary/15 text-primary"
      : "bg-sky-100 text-sky-700";
  return (
    <div className="flex items-center gap-3 rounded-xl bg-white/80 backdrop-blur border border-gray-200/70 shadow-sm px-4 py-3">
      <span
        className={`h-9 w-9 rounded-lg flex items-center justify-center ${toneClasses}`}
      >
        {icon}
      </span>
      <div className="leading-tight">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">
          {label}
        </p>
        <p className="text-xl font-bold text-gray-900 tabular-nums mt-0.5">
          {value}
        </p>
      </div>
    </div>
  );
}

function UserPlusIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="w-4 h-4"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <line x1="19" y1="8" x2="19" y2="14" />
      <line x1="22" y1="11" x2="16" y2="11" />
    </svg>
  );
}

function QrCodeIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="w-4 h-4"
    >
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3zM20 14h1v1h-1zM14 20h1v1h-1zM20 20h1v1h-1zM17 17h3v3h-3z" />
    </svg>
  );
}
