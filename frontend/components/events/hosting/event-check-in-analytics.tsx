import { useMemo, useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDistanceToNowStrict } from "date-fns";
import {
  AlertTriangle,
  Ban,
  Clock,
  HelpCircle,
  Repeat,
  ScanLine,
  TrendingUp,
  Undo2,
  UserCheck,
} from "lucide-react";
import { EventMetricGrid, EventMetricTile, EventTabSection } from "@/components/events/event-tab-ui";
import { cn } from "@/lib/utils";
import { roleLabel, type CheckInAnalytics, type CheckInScan, type ScanResult } from "@/lib/eventHosting";

const PRIMARY = "hsl(var(--primary))";
const AXIS_INK = "#9ca3af";

type ScanFilter = "all" | "problems";

const RESULT_META: Record<ScanResult, { label: string; icon: typeof UserCheck; tone: string }> = {
  checked_in: {
    label: "Checked in",
    icon: UserCheck,
    tone: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30",
  },
  already_checked_in: {
    label: "Repeat scan",
    icon: Repeat,
    tone: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30",
  },
  refused: {
    label: "Refused",
    icon: Ban,
    tone: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30",
  },
  unknown: {
    label: "Unknown code",
    icon: HelpCircle,
    tone: "bg-gray-100 text-gray-700 ring-gray-200 dark:bg-muted dark:text-gray-300 dark:ring-border",
  },
  undone: {
    label: "Undone",
    icon: Undo2,
    tone: "bg-gray-100 text-gray-600 ring-gray-200 dark:bg-muted dark:text-gray-400 dark:ring-border",
  },
};

const CHANNEL_LABEL: Record<string, string> = {
  mobile_app: "Mobile app",
  door_staff: "Door-staff link",
  dashboard: "Dashboard",
};

// ── time formatting (in the event's own timezone) ─────────────────────────

function fmt(value: string | Date, timeZone: string, opts: Intl.DateTimeFormatOptions): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone, ...opts }).format(d);
  } catch {
    return new Intl.DateTimeFormat(undefined, opts).format(d);
  }
}

function bucketLabel(start: string, minutes: number | null, timeZone: string, multiDay: boolean): string {
  if (minutes && minutes >= 1440) return fmt(start, timeZone, { day: "numeric", month: "short" });
  const time = fmt(start, timeZone, { hour: "numeric", minute: "2-digit" });
  return multiDay ? `${fmt(start, timeZone, { day: "numeric", month: "short" })}, ${time}` : time;
}

function bucketRange(start: string, minutes: number | null, timeZone: string): string {
  if (!minutes) return fmt(start, timeZone, { hour: "numeric", minute: "2-digit" });
  if (minutes >= 1440) return fmt(start, timeZone, { weekday: "short", day: "numeric", month: "short" });
  const end = new Date(new Date(start).getTime() + minutes * 60_000);
  const day = fmt(start, timeZone, { day: "numeric", month: "short" });
  const from = fmt(start, timeZone, { hour: "numeric", minute: "2-digit" });
  const to = fmt(end, timeZone, { hour: "numeric", minute: "2-digit" });
  return `${day}, ${from} – ${to}`;
}

function ago(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${formatDistanceToNowStrict(d)} ago`;
}

// ── building blocks ───────────────────────────────────────────────────────

function Meter({ value, max, className }: { value: number; max: number; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-muted", className)}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

function SectionEmpty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-xs text-gray-500 dark:text-gray-400">{children}</p>;
}

/** Expected vs arrived for each group (role, ticket type). */
function ArrivalBreakdown({
  rows,
  onSelect,
}: {
  rows: CheckInAnalytics["by_role"];
  onSelect?: (key: string) => void;
}) {
  if (!rows.length) return <SectionEmpty>No one is expected yet.</SectionEmpty>;
  return (
    <ul className="space-y-3">
      {rows.map((row) => {
        const pct = row.expected ? Math.round((row.checked_in / row.expected) * 100) : 0;
        const content = (
          <>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="truncate font-medium text-gray-800 dark:text-gray-200">{row.label}</span>
              <span className="shrink-0 tabular-nums text-gray-500 dark:text-gray-400">
                <span className="font-semibold text-gray-900 dark:text-gray-100">{row.checked_in}</span> / {row.expected}
                <span className="ml-2 inline-block w-9 text-right">{pct}%</span>
              </span>
            </div>
            <Meter value={row.checked_in} max={row.expected} className="mt-1.5" />
          </>
        );
        return (
          <li key={row.key || row.label}>
            {onSelect ? (
              <button
                type="button"
                onClick={() => onSelect(row.key)}
                className="block w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                title={`See ${row.label.toLowerCase()} in the guest list`}
              >
                {content}
              </button>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Simple ranked counts (channel, scanner, company). */
function RankedList({ rows, empty }: { rows: { key: string; label: string; count: number }[]; empty: string }) {
  if (!rows.length) return <SectionEmpty>{empty}</SectionEmpty>;
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate font-medium text-gray-800 dark:text-gray-200">{row.label}</span>
            <span className="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-gray-100">{row.count}</span>
          </div>
          <Meter value={row.count} max={max} className="mt-1.5" />
        </li>
      ))}
    </ul>
  );
}

function ArrivalsTooltip({ active, payload, mode, minutes, timeZone }: any) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-border dark:bg-card">
      <p className="font-medium text-gray-900 dark:text-gray-100">{bucketRange(point.start, minutes, timeZone)}</p>
      <p className="mt-0.5 text-gray-600 dark:text-gray-300">
        {mode === "cumulative" ? (
          <>
            <span className="font-semibold tabular-nums">{point.cumulative}</span> checked in by then
          </>
        ) : (
          <>
            <span className="font-semibold tabular-nums">{point.count}</span>{" "}
            {point.count === 1 ? "arrival" : "arrivals"}
          </>
        )}
      </p>
    </div>
  );
}

function ArrivalsChart({ data }: { data: CheckInAnalytics }) {
  const [mode, setMode] = useState<"interval" | "cumulative">("interval");
  const { points, bucket_minutes: minutes } = data.timeline;
  const tz = data.timezone;
  const multiDay = useMemo(() => {
    if (points.length < 2) return false;
    const first = fmt(points[0].start, tz, { day: "numeric", month: "numeric", year: "numeric" });
    const last = fmt(points[points.length - 1].start, tz, { day: "numeric", month: "numeric", year: "numeric" });
    return first !== last;
  }, [points, tz]);
  const chartData = useMemo(
    () => points.map((p) => ({ ...p, label: bucketLabel(p.start, minutes, tz, multiDay) })),
    [points, minutes, tz, multiDay],
  );

  const intervalName =
    minutes == null ? "" : minutes >= 1440 ? "per day" : minutes >= 60 ? `per ${minutes / 60} h` : `per ${minutes} min`;

  return (
    <EventTabSection
      title="Arrivals over time"
      action={
        points.length ? (
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 dark:border-border dark:bg-card" role="tablist" aria-label="Chart view">
            {(
              [
                ["interval", `Arrivals ${intervalName}`],
                ["cumulative", "Running total"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                  mode === value
                    ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                    : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null
      }
    >
      {points.length === 0 ? (
        <div className="flex h-[240px] flex-col items-center justify-center text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ScanLine className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">No arrivals yet</p>
          <p className="mt-1 max-w-xs text-xs text-gray-500 dark:text-gray-400">
            Scan passes from this tab or the door-staff link. Arrivals show up here as they happen.
          </p>
        </div>
      ) : (
        <div className="h-[260px] w-full text-gray-200 dark:text-gray-700" aria-label="Arrivals over time chart" role="img">
          <ResponsiveContainer width="100%" height="100%">
            {mode === "interval" ? (
              <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                <CartesianGrid vertical={false} stroke="currentColor" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: AXIS_INK }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: AXIS_INK }} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: "currentColor", opacity: 0.35 }}
                  content={<ArrivalsTooltip mode="interval" minutes={minutes} timeZone={tz} />}
                />
                <Bar dataKey="count" fill={PRIMARY} radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            ) : (
              <AreaChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                <defs>
                  <linearGradient id="checkin-cumulative" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={PRIMARY} stopOpacity={0.25} />
                    <stop offset="100%" stopColor={PRIMARY} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="currentColor" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: AXIS_INK }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: AXIS_INK }} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ stroke: AXIS_INK, strokeDasharray: "3 3" }}
                  content={<ArrivalsTooltip mode="cumulative" minutes={minutes} timeZone={tz} />}
                />
                <Area
                  type="monotone"
                  dataKey="cumulative"
                  stroke={PRIMARY}
                  strokeWidth={2}
                  fill="url(#checkin-cumulative)"
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </EventTabSection>
  );
}

function ScanRow({ scan, timeZone }: { scan: CheckInScan; timeZone: string }) {
  const meta = RESULT_META[scan.result] ?? RESULT_META.unknown;
  const Icon = meta.icon;
  const who = scan.participant;
  const sub = [
    CHANNEL_LABEL[scan.channel] ?? scan.channel,
    scan.scanned_by ? `by ${scan.scanned_by}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-1 ring-inset", meta.tone)}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
            {who ? who.display_name : scan.code ? <span className="font-mono text-xs">{scan.code}</span> : "Unknown code"}
          </span>
          <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", meta.tone)}>
            {meta.label}
          </span>
        </div>
        <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
          {[who?.company, who ? roleLabel(who.role) : null].filter(Boolean).join(" · ")}
          {who ? " — " : ""}
          {sub}
        </p>
        {scan.detail && scan.result !== "checked_in" ? (
          <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">{scan.detail}</p>
        ) : null}
      </div>
      <time
        dateTime={scan.created_at}
        title={fmt(scan.created_at, timeZone, { dateStyle: "medium", timeStyle: "short" })}
        className="shrink-0 text-[11px] tabular-nums text-gray-400"
      >
        {ago(scan.created_at)}
      </time>
    </li>
  );
}

function ScanFeed({ data }: { data: CheckInAnalytics }) {
  const [filter, setFilter] = useState<ScanFilter>("all");
  const problems = data.scans.already_checked_in + data.scans.refused + data.scans.unknown;
  const rows =
    filter === "problems"
      ? data.recent_scans.filter((s) => s.result === "refused" || s.result === "unknown" || s.result === "already_checked_in")
      : data.recent_scans;

  return (
    <section className="overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-xs dark:border-border dark:bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3 dark:border-border">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Live scan feed</h3>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Every scan at the door, newest first.</p>
        </div>
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 dark:border-border dark:bg-card" role="tablist" aria-label="Scan filter">
          {(
            [
              ["all", "All scans"],
              ["problems", `Needs attention${problems ? ` (${problems})` : ""}`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                filter === value
                  ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                  : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <SectionEmpty>
          {filter === "problems" ? "No repeat, refused or unknown scans. The door is running smoothly." : "No scans yet."}
        </SectionEmpty>
      ) : (
        <ul className="max-h-[420px] divide-y divide-gray-100 overflow-y-auto dark:divide-border">
          {rows.map((scan) => (
            <ScanRow key={scan.id} scan={scan} timeZone={data.timezone} />
          ))}
        </ul>
      )}
    </section>
  );
}

// ── the analytics view ───────────────────────────────────────────────────

export default function EventCheckInAnalytics({
  data,
  onShowGuests,
}: {
  data: CheckInAnalytics;
  /** Jump to the guest list, optionally filtered. */
  onShowGuests: (opts: { status?: "checked_in" | "registered"; role?: string }) => void;
}) {
  const { summary, scans, timezone: tz } = data;
  const peak = summary.peak;
  const showTickets = data.by_ticket_type.length > 1 || (data.by_ticket_type[0]?.key ?? "") !== "";
  const scanRows = data.by_scanner.map((s) => ({ key: s.key || "door", label: s.name, count: s.count }));
  const companyRows = data.top_companies.map((c) => ({ key: c.name, label: c.name, count: c.count }));
  const scanIssues = [
    scans.already_checked_in ? `${scans.already_checked_in} repeat` : null,
    scans.refused ? `${scans.refused} refused` : null,
    scans.unknown ? `${scans.unknown} unknown` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-5">
      <EventMetricGrid columns={4}>
        <EventMetricTile
          label="Checked in"
          value={
            <span>
              {summary.checked_in}
              <span className="text-sm font-medium text-gray-400"> / {summary.expected}</span>
            </span>
          }
          icon={UserCheck}
          trend={{ value: `${summary.checkin_rate}%`, positive: summary.checkin_rate > 0 }}
          sublabel={summary.checked_in ? "See who is here" : "No one has arrived yet"}
          onClick={() => onShowGuests({ status: "checked_in" })}
        />
        <EventMetricTile
          label="Not arrived yet"
          value={summary.not_arrived}
          icon={Clock}
          sublabel={summary.not_arrived ? "See who is still expected" : "Everyone is here"}
          onClick={() => onShowGuests({ status: "registered" })}
        />
        <EventMetricTile
          label="Busiest window"
          value={peak ? peak.count : "—"}
          icon={TrendingUp}
          sublabel={peak ? `${peak.count === 1 ? "arrival" : "arrivals"}, ${bucketRange(peak.start, peak.bucket_minutes, tz)}` : "Shows once people arrive"}
        />
        <EventMetricTile
          label="Scans"
          value={scans.total}
          icon={ScanLine}
          badge={
            scans.refused + scans.unknown > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30">
                <AlertTriangle className="h-3 w-3" aria-hidden />
                {scans.refused + scans.unknown} issue{scans.refused + scans.unknown === 1 ? "" : "s"}
              </span>
            ) : undefined
          }
          sublabel={scanIssues.length ? scanIssues.join(" · ") : scans.total ? "All scans went through" : "No scans yet"}
        />
      </EventMetricGrid>

      {summary.first_check_in_at ? (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          First arrival {fmt(summary.first_check_in_at, tz, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
          {summary.last_check_in_at && summary.last_check_in_at !== summary.first_check_in_at
            ? ` · latest ${ago(summary.last_check_in_at)}`
            : ""}
          {" · "}times in {tz.replace(/_/g, " ")}
        </p>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <ArrivalsChart data={data} />
        </div>
        <div className="xl:col-span-2">
          <ScanFeed data={data} />
        </div>
      </div>

      <div className={cn("grid gap-5", showTickets ? "lg:grid-cols-2" : "lg:grid-cols-1")}>
        <EventTabSection title="Arrivals by role">
          <ArrivalBreakdown rows={data.by_role} onSelect={(role) => onShowGuests({ role })} />
        </EventTabSection>
        {showTickets ? (
          <EventTabSection title="Arrivals by ticket type">
            <ArrivalBreakdown rows={data.by_ticket_type} />
          </EventTabSection>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <EventTabSection title="How people checked in">
          <RankedList
            rows={data.by_channel.map((c) => ({ key: c.key, label: c.label, count: c.count }))}
            empty="No check-ins yet."
          />
        </EventTabSection>
        <EventTabSection title="Check-ins by team member">
          <RankedList rows={scanRows} empty="No one has scanned anyone in yet." />
        </EventTabSection>
        <EventTabSection title="Top companies arrived">
          <RankedList rows={companyRows} empty="Companies show here as people arrive." />
        </EventTabSection>
      </div>
    </div>
  );
}
