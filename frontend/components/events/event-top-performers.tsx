import { useMemo, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import {
  ChevronDown,
  ExternalLink,
  Building2,
  Mail,
  Calendar,
  Trophy,
  PanelRightOpen,
} from "lucide-react";
import { HiOutlineChartBar } from "react-icons/hi2";
import {
  recordDetailCardClass,
  recordDetailCardHeaderClass,
} from "@/lib/record-detail-ui";
import { cn } from "@/lib/utils";

import apiClient from "@/lib/apiClient";
import { getEventTopPerformers } from "@/lib/eventsService";
import { UserAvatar } from "@/components/ui/user-avatar";
import LeadQuickSummarySheet, {
  type LeadQuickSummary,
} from "@/components/leads/lead-quick-summary-sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
};

type LeadRow = LeadQuickSummary;

interface EventTopPerformersProps {
  workspaceId: string;
  eventId: string;
}

const METRIC_LABELS: Record<Metric, string> = {
  leads: "Leads",
  scans: "Scans",
  total: "Total activity",
};

const METRIC_DESCRIPTIONS: Record<Metric, string> = {
  leads: "Leads captured at this event",
  scans: "Business card scans during this event",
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
    return new Date(s).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return s;
  }
}

const SOURCE_LABELS: Record<string, string> = {
  qr: "QR scan",
  ocr: "Badge",
  manual: "Manual",
  crm: "CRM sync",
  demo_booking: "Demo booking",
  csv: "CSV",
  business_card: "Business card",
};

export default function EventTopPerformers({
  workspaceId,
  eventId,
}: EventTopPerformersProps) {
  const [metric, setMetric] = useState<Metric>("leads");
  const [selected, setSelected] = useState<PerformerRow | null>(null);

  const { data, error, isLoading } = useSWR<TopPerformersResponse>(
    workspaceId && eventId
      ? ["event-top-performers", workspaceId, eventId, metric]
      : null,
    () => getEventTopPerformers(workspaceId, eventId, { metric, limit: 10 }),
    { revalidateOnFocus: false },
  );

  const rows = data?.results ?? [];
  const totalCount = data?.total ?? 0;

  const maxValue = useMemo(() => {
    if (!rows.length) return 0;
    return rows.reduce((max, r) => {
      const v = valueFor(r, metric);
      return v > max ? v : max;
    }, 0);
  }, [rows, metric]);

  return (
    <div className={recordDetailCardClass}>
      <div className={cn("flex items-center justify-between gap-3 px-4 py-3", recordDetailCardHeaderClass)}>
        <div className="flex min-w-0 items-center gap-2">
          <HiOutlineChartBar className="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden />
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Top performers</h3>
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-gray-600 hover:bg-gray-100/70 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-accent dark:hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-200 dark:focus-visible:ring-border">
              <span>{METRIC_LABELS[metric]}</span>
              <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[160px]">
              {METRIC_OPTIONS.map((m) => (
                <DropdownMenuItem
                  key={m}
                  onSelect={() => setMetric(m)}
                  className={metric === m ? "bg-gray-50 dark:bg-accent font-medium text-primary" : ""}
                >
                  {METRIC_LABELS[m]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {totalCount > rows.length ? (
          <Link
            href={`${workspacePath(workspaceId, `/${eventId}`)}?tab=leads`}
            className="text-xs font-medium text-[#8061FF] hover:underline whitespace-nowrap"
          >
            View all
          </Link>
        ) : null}
      </div>

      <div className="px-4 py-3">
      {isLoading ? (
        <div className="flex items-end justify-start gap-4 h-56 pb-10">
          {[0, 1, 2, 3, 4, 5].map((i) => (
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
        <p className="py-6 text-center text-sm text-gray-500">
          No activity yet — leads and scans will rank your team here.
        </p>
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
      />
      </div>
    </div>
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
  const CHART_HEIGHT = 220;
  const MIN_BAR_HEIGHT = 72;

  return (
    <div className="pt-6 overflow-x-auto">
      <div
        className="flex items-end justify-start gap-4 min-w-max"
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

      <div className="flex items-start justify-start gap-4 mt-8 min-w-max">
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  performer: PerformerRow | null;
  workspaceId: string;
  eventId: string;
}) {
  const [summaryLead, setSummaryLead] = useState<LeadRow | null>(null);

  const { data, isLoading, error } = useSWR<{
    results?: LeadRow[];
    data?: LeadRow[];
  }>(
    open && performer
      ? [
          "performer-event-leads",
          workspaceId,
          eventId,
          performer.user_id,
        ]
      : null,
    () =>
      apiClient.get(
        `/v1/${workspaceId}/leads/?event_id=${eventId}&captured_by=${performer!.user_id}&page_size=200`,
      ),
    { revalidateOnFocus: false },
  );

  const leads: LeadRow[] = useMemo(() => {
    if (!data) return [];
    if (Array.isArray(data)) return data as unknown as LeadRow[];
    return data.results ?? data.data ?? [];
  }, [data]);

  const leadsCount = performer?.leads_count ?? 0;
  const scansCount = performer?.scans_count ?? 0;
  const seeAllHref = `${workspacePath(
    workspaceId,
    `/${eventId}`,
  )}?tab=leads`;

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden gap-0 flex flex-col h-[80vh] max-h-[720px]">
        <DialogHeader className="relative px-8 pt-8 pb-6 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent border-b border-gray-100 space-y-0 flex-shrink-0">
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
            <div className="min-w-0 flex-1 pt-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/80 backdrop-blur px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-primary border border-primary/20 mb-2">
                <Trophy className="w-3 h-3" />
                Top performer
              </div>
              <DialogTitle className="text-xl font-semibold text-gray-900 leading-tight truncate">
                {performer?.name || "Team member"}
              </DialogTitle>
              {performer?.email ? (
                <p className="text-sm text-gray-500 mt-1 truncate inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-gray-400" />
                  {performer.email}
                </p>
              ) : null}
            </div>
          </div>

          <div className="relative grid grid-cols-2 gap-3 mt-6">
            <StatTile
              label="Leads captured"
              value={leadsCount}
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
                Leads added by {performer?.name || "this member"} at this event
                will appear here.
              </p>
            </div>
          ) : (
            <div className="px-2 py-3">
              <table className="w-full text-sm table-fixed">
                <colgroup>
                  <col className="w-[36%]" />
                  <col className="w-[22%]" />
                  <col className="w-[14%]" />
                  <col className="w-[10%]" />
                  <col className="w-[14%]" />
                  <col className="w-[4%]" />
                </colgroup>
                <thead className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="text-left px-6 pb-3 pt-2">Lead</th>
                    <th className="text-left px-3 pb-3 pt-2">Company</th>
                    <th className="text-left px-3 pb-3 pt-2">Source</th>
                    <th className="text-right px-3 pb-3 pt-2">Score</th>
                    <th className="text-left px-3 pb-3 pt-2">Captured</th>
                    <th className="px-3 pb-3 pt-2" aria-label="" />
                  </tr>
                </thead>
                <tbody>
                  {leads.map((lead) => {
                    const name = leadName(lead);
                    return (
                      <tr
                        key={lead.id}
                        className="group border-t border-gray-100 transition-colors hover:bg-gray-50/80"
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar
                              name={name}
                              email={lead.email || undefined}
                              toneSeed={lead.email || name}
                              size="lg"
                              className="flex-shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900 truncate">
                                {name}
                              </p>
                              {lead.email ? (
                                <p className="text-xs text-gray-500 truncate mt-0.5">
                                  {lead.email}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-4">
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
                        <td className="px-3 py-4">
                          <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-gray-700 whitespace-nowrap">
                            {SOURCE_LABELS[lead.source || ""] ||
                              lead.source ||
                              "—"}
                          </span>
                        </td>
                        <td className="px-3 py-4 text-right tabular-nums">
                          {typeof lead.lead_score === "number" ? (
                            <span
                              className={`inline-flex items-center justify-center min-w-[38px] h-6 rounded-md px-2 text-xs font-semibold ${scorePillClasses(
                                lead.lead_score,
                              )}`}
                            >
                              {lead.lead_score}
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-4 text-sm text-gray-600 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-gray-400" />
                            {formatDate(lead.captured_at)}
                          </span>
                        </td>
                        <td className="px-3 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSummaryLead(lead)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-300 transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 group-hover:text-primary"
                            aria-label={`Quick summary for ${name}`}
                            title="Quick summary"
                          >
                            <PanelRightOpen className="h-4 w-4" />
                          </button>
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
              ? `Showing ${leads.length} of ${leadsCount} ${leadsCount === 1 ? "lead" : "leads"}`
              : "No leads to display"}
          </p>
          <Link
            href={seeAllHref}
            className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
          >
            Open event leads
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>
      </DialogContent>
    </Dialog>

    <LeadQuickSummarySheet
      open={!!summaryLead}
      onOpenChange={(next) => !next && setSummaryLead(null)}
      lead={summaryLead}
      workspaceId={workspaceId}
    />
    </>
  );
}

function scorePillClasses(score: number) {
  if (score >= 80) return "bg-emerald-100 text-emerald-700";
  if (score >= 50) return "bg-amber-100 text-amber-700";
  if (score >= 25) return "bg-sky-100 text-sky-700";
  return "bg-gray-100 text-gray-700";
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
    <div className="flex items-center gap-3 rounded-xl border border-[rgb(242,239,237)] bg-white/80 px-4 py-3 shadow-sm backdrop-blur">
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
