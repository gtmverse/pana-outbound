/**
 * Insights: how the team's outreach is performing over 7 / 30 / 90 days.
 * KPIs with deltas, a daily chart, the funnel, per-segment results, agent
 * workload and the mix of reply intents.
 */
import { useState, type ReactElement } from "react";
import Head from "next/head";
import Link from "next/link";
import useSWR from "swr";
import { ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Minus } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { PerformanceBadge } from "@/components/outbound/agent";
import { AGENTS, AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { pageTitle } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { INTENT_LABEL, outbound, type Insights, type InsightsTotals } from "@/lib/outbound";

type Days = 7 | 30 | 90;
const PERIODS: { days: Days; label: string }[] = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

/* Validated series colours (dataviz validator: CVD ΔE ≥ 12.8). */
const SENT = "#818cf8";
const REPLIES = "#0d9488";
const HOT = "#c026d3";

const KIND_LABEL: Record<string, string> = {
  found_prospect: "prospects found",
  wrote_email: "emails written",
  wrote_sequence: "sequences written",
  queued_email: "emails queued",
  emailed: "emails sent",
  reply_received: "replies read",
  drafted_reply: "replies drafted",
  answered_reply: "replies answered",
  segment_created: "segments opened",
  segment_paused: "segments paused",
  segment_resumed: "segments resumed",
  segment_completed: "segments finished",
  segment_scaling: "segments scaled",
  capacity_shifted: "budget moves",
  command: "requests handled",
};

const INTENT_COLOR: Record<string, string> = {
  interested: "bg-emerald-500",
  meeting: "bg-indigo-500",
  question: "bg-sky-500",
  referral: "bg-violet-500",
  objection: "bg-amber-500",
  not_interested: "bg-gray-400",
  out_of_office: "bg-gray-300",
  unsubscribe: "bg-red-400",
  auto_reply: "bg-gray-200",
  other: "bg-gray-200",
};

const card = "rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card";
const label = "text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400";

function pct(v: number | null | undefined, digits = 1): string {
  return v === null || v === undefined ? "—" : `${(v * 100).toFixed(digits)}%`;
}

function credits(v: number | null | undefined): string {
  return v === null || v === undefined ? "—" : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 })} cr`;
}

function shortDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  return days <= 7
    ? d.toLocaleDateString(undefined, { weekday: "short" })
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Change vs the previous period. `lowerIsBetter` flips the colour (e.g. cost). */
function Delta({ now, before, lowerIsBetter = false, asRate = false }: { now: number | null; before: number | null; lowerIsBetter?: boolean; asRate?: boolean }) {
  if (now === null || before === null || now === before) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] text-gray-400">
        <Minus className="h-3 w-3" /> no change
      </span>
    );
  }
  const up = now > before;
  const good = lowerIsBetter ? !up : up;
  const text = asRate
    ? `${Math.abs((now - before) * 100).toFixed(1)} pts`
    : before === 0
      ? "new"
      : `${Math.round(Math.abs(((now - before) / before) * 100))}%`;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[11px] font-medium", good ? "text-emerald-600" : "text-red-600")}>
      <Icon className="h-3 w-3" />
      {text}
    </span>
  );
}

function Kpis({ t, p }: { t: InsightsTotals; p: InsightsTotals }) {
  const tiles = [
    { label: "Prospects found", value: t.found.toLocaleString(), delta: <Delta now={t.found} before={p.found} /> },
    { label: "Emails sent", value: t.sent.toLocaleString(), delta: <Delta now={t.sent} before={p.sent} /> },
    { label: "Reply rate", value: pct(t.reply_rate), delta: <Delta now={t.reply_rate} before={p.reply_rate} asRate /> },
    { label: "Hot leads", value: t.hot_leads.toLocaleString(), delta: <Delta now={t.hot_leads} before={p.hot_leads} />, accent: true },
    { label: "Meetings", value: t.meetings.toLocaleString(), delta: <Delta now={t.meetings} before={p.meetings} />, accent: true },
    {
      label: "Cost per hot lead",
      value: credits(t.cost_per_hot_lead),
      delta: <Delta now={t.cost_per_hot_lead} before={p.cost_per_hot_lead} lowerIsBetter />,
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {tiles.map((k) => (
        <div key={k.label} className={cn(card, "px-4 py-3")}>
          <p className={label}>{k.label}</p>
          <p className={cn("mt-0.5 text-2xl font-semibold tabular-nums tracking-tight", k.accent ? "text-primary" : "text-gray-950 dark:text-foreground")}>
            {k.value}
          </p>
          <div className="mt-0.5">{k.delta}</div>
        </div>
      ))}
    </div>
  );
}

function ChartTooltip({ active, payload, label: day }: { active?: boolean; payload?: { dataKey: string; value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const get = (k: string) => payload.find((p) => p.dataKey === k)?.value ?? 0;
  const rows = [
    { name: "Sent", color: SENT, value: get("sent") },
    { name: "Replies", color: REPLIES, value: get("replies") },
    { name: "Hot leads", color: HOT, value: get("hot_leads") },
  ];
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-border dark:bg-card">
      <p className="mb-1 font-medium text-gray-900 dark:text-foreground">
        {day ? new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : ""}
      </p>
      {rows.map((r) => (
        <p key={r.name} className="flex items-center gap-2 text-gray-600 dark:text-muted-foreground">
          <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
          {r.name}
          <span className="ml-auto pl-4 font-semibold tabular-nums text-gray-900 dark:text-foreground">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

function DailyChart({ data, days }: { data: Insights["daily"]; days: number }) {
  const hot = data;
  const empty = data.every((d) => !d.sent && !d.replies);
  return (
    <div className={cn(card, "p-5")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Emails and replies per day</h2>
          <p className="text-xs text-muted-foreground">Bars are emails Relay sent; the line is replies Echo received.</p>
        </div>
        <div className="flex items-center gap-4 text-xs text-gray-600 dark:text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: SENT }} />Sent</span>
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded" style={{ background: REPLIES }} />Replies</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: HOT }} />Hot lead</span>
        </div>
      </div>
      {empty ? (
        <p className="py-16 text-center text-sm text-muted-foreground">No emails sent in this period yet.</p>
      ) : (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={hot} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
              <CartesianGrid vertical={false} stroke="#f1f1f4" />
              <XAxis
                dataKey="date"
                tickFormatter={(v) => shortDate(v, days)}
                tick={{ fontSize: 11, fill: "#9ca3af" }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={16}
              />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(99,102,241,0.06)" }} />
              <Bar dataKey="sent" fill={SENT} radius={[4, 4, 0, 0]} maxBarSize={days <= 7 ? 36 : 14} minPointSize={2} isAnimationActive={false} />
              <Line
                type="monotone"
                dataKey="replies"
                stroke={REPLIES}
                strokeWidth={2}
                isAnimationActive={false}
                activeDot={{ r: 4 }}
                // Hot-lead days get a fuchsia dot on the replies line.
                dot={(props: { cx?: number; cy?: number; index?: number; payload?: { hot_leads?: number } }) =>
                  props.payload?.hot_leads ? (
                    <circle key={`hot-${props.index}`} cx={props.cx} cy={props.cy} r={5} fill={HOT} stroke="#fff" strokeWidth={2} />
                  ) : (
                    <g key={`none-${props.index}`} />
                  )
                }
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function Funnel({ t }: { t: InsightsTotals }) {
  const steps = [
    { label: "Found", value: t.found, agent: "scout" as AgentId },
    { label: "Emailed", value: t.sent, agent: "relay" as AgentId },
    { label: "Replied", value: t.replies, agent: "echo" as AgentId },
    { label: "Hot leads", value: t.hot_leads, agent: "echo" as AgentId },
    { label: "Meetings", value: t.meetings, agent: "echo" as AgentId },
  ];
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <div className={cn(card, "p-5")}>
      <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Funnel</h2>
      <p className="mb-4 text-xs text-muted-foreground">From the people Scout found to booked meetings.</p>
      <div className="space-y-2.5">
        {steps.map((s, i) => {
          const prev = i > 0 ? steps[i - 1].value : null;
          return (
            <div key={s.label} className="flex items-center gap-3">
              <AgentAvatar id={s.agent} size="xs" />
              <span className="w-20 shrink-0 text-xs text-gray-600 dark:text-muted-foreground">{s.label}</span>
              <div className="relative h-6 flex-1 overflow-hidden rounded-md bg-gray-50 dark:bg-muted/40">
                <div
                  className="h-6 rounded-md bg-gradient-to-r from-indigo-500 to-violet-500"
                  style={{ width: `${Math.max(s.value ? 2 : 0, (s.value / max) * 100)}%` }}
                />
              </div>
              <span className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums text-gray-900 dark:text-foreground">
                {s.value.toLocaleString()}
              </span>
              <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-gray-400">
                {prev ? `${Math.round((s.value / prev) * 100)}%` : ""}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Intents({ intents }: { intents: Insights["intents"] }) {
  const total = intents.reduce((t, i) => t + i.count, 0);
  return (
    <div className={cn(card, "p-5")}>
      <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">What prospects said</h2>
      <p className="mb-4 text-xs text-muted-foreground">How Echo classified every reply.</p>
      {!total ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No replies in this period.</p>
      ) : (
        <>
          <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full">
            {intents.map((i) => (
              <span
                key={i.intent}
                title={`${INTENT_LABEL[i.intent] ?? i.intent}: ${i.count}`}
                className={cn("h-3", INTENT_COLOR[i.intent] ?? "bg-gray-300")}
                style={{ width: `${(i.count / total) * 100}%` }}
              />
            ))}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
            {intents.map((i) => (
              <li key={i.intent} className="flex items-center gap-2 text-xs text-gray-600 dark:text-muted-foreground">
                <span className={cn("h-2 w-2 rounded-full", INTENT_COLOR[i.intent] ?? "bg-gray-300")} />
                {INTENT_LABEL[i.intent] ?? i.intent}
                <span className="ml-auto tabular-nums font-medium text-gray-900 dark:text-foreground">{i.count}</span>
                <span className="w-9 text-right tabular-nums text-gray-400">{Math.round((i.count / total) * 100)}%</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Agents({ agents }: { agents: Insights["agents"] }) {
  const order: AgentId[] = ["atlas", "scout", "quill", "relay", "echo"];
  const byId = new Map(agents.map((a) => [a.agent, a]));
  return (
    <div>
      <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">What each agent did</h2>
      <p className="mb-3 text-xs text-muted-foreground">Work logged by the team in this period.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {order.map((id) => {
          const a = AGENTS[id];
          const row = byId.get(id);
          return (
            <div key={id} className={cn(card, "p-4")}>
              <div className="flex items-center gap-2.5">
                <AgentAvatar id={id} />
                <div className="leading-tight">
                  <p className="text-sm font-semibold text-gray-950 dark:text-foreground">{a.name}</p>
                  <p className="text-[11px] text-muted-foreground">{a.role}</p>
                </div>
                <span className="ml-auto text-xl font-semibold tabular-nums text-gray-950 dark:text-foreground">{row?.total ?? 0}</span>
              </div>
              <ul className="mt-3 space-y-1 border-t border-gray-100 pt-3 dark:border-border">
                {(row?.kinds ?? []).slice(0, 3).map((k) => (
                  <li key={k.kind} className="flex items-center justify-between text-xs text-gray-600 dark:text-muted-foreground">
                    <span className="truncate">{KIND_LABEL[k.kind] ?? k.kind.replace(/_/g, " ")}</span>
                    <span className="tabular-nums font-medium text-gray-900 dark:text-foreground">{k.count}</span>
                  </li>
                ))}
                {!row?.kinds?.length ? <li className="text-xs text-gray-400">Nothing logged</li> : null}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Segments({ workspaceId, segments }: { workspaceId: string; segments: Insights["segments"] }) {
  const best = Math.max(0.0001, ...segments.map((s) => s.reply_rate ?? 0));
  return (
    <div>
      <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">By segment</h2>
      <p className="mb-3 text-xs text-muted-foreground">Best reply rate first. Atlas moves budget toward the top rows.</p>
      <div className={cn(card, "overflow-hidden shadow-sm")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left dark:border-border">
                <th className={cn(label, "px-5 py-3 font-medium")}>Segment</th>
                <th className={cn(label, "px-3 py-3 text-right font-medium")}>Found</th>
                <th className={cn(label, "px-3 py-3 text-right font-medium")}>Sent</th>
                <th className={cn(label, "px-3 py-3 font-medium")}>Reply rate</th>
                <th className={cn(label, "px-3 py-3 text-right font-medium")}>Hot</th>
                <th className={cn(label, "px-3 py-3 text-right font-medium")}>Meetings</th>
                <th className={cn(label, "px-3 py-3 text-right font-medium")}>Credits</th>
                <th className={cn(label, "px-5 py-3 text-right font-medium")}>Per hot lead</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-border">
              {segments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-sm text-muted-foreground">No segments yet.</td>
                </tr>
              ) : (
                segments.map((s) => (
                  <tr key={s.id} className="group transition-colors hover:bg-gray-50/70 dark:hover:bg-muted/30">
                    <td className="px-5 py-3.5">
                      <Link
                        href={workspacePath(workspaceId, `/autopilot/${s.id}`)}
                        className="font-semibold text-gray-950 group-hover:text-primary dark:text-foreground"
                      >
                        {s.name}
                      </Link>
                      <div className="mt-1 flex items-center gap-2">
                        <PerformanceBadge performance={s.performance} status={s.status} />
                        {typeof s.fit_score === "number" ? <span className="text-[11px] text-gray-400">{s.fit_score}% fit</span> : null}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-gray-700 dark:text-foreground">{s.found}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-gray-700 dark:text-foreground">{s.sent}</td>
                    <td className="px-3 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                          <span className="block h-1.5 rounded-full bg-teal-600" style={{ width: `${((s.reply_rate ?? 0) / best) * 100}%` }} />
                        </span>
                        <span className="w-12 text-xs tabular-nums text-gray-700 dark:text-foreground">{pct(s.reply_rate)}</span>
                        <span className="text-[11px] tabular-nums text-gray-400">{s.replies} repl.</span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums font-medium text-primary">{s.hot}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-gray-700 dark:text-foreground">{s.meetings}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-muted-foreground">{credits(s.credits)}</td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-gray-700 dark:text-foreground">{credits(s.cost_per_hot)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function InsightsPage() {
  const workspaceId = useWorkspaceId() as string | undefined;
  const [days, setDays] = useState<Days>(30);
  const { data, error, isLoading } = useSWR(
    workspaceId ? ["outbound-insights", workspaceId, days] : null,
    () => outbound.getInsights(workspaceId as string, days),
    { keepPreviousData: true, refreshInterval: 60000, shouldRetryOnError: false },
  );

  return (
    <>
      <Head>
        <title>{pageTitle("Insights")}</title>
      </Head>
      <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-sm">
                  <BarChart3 className="h-4 w-4" />
                </span>
                <h1 className="text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">Insights</h1>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">How the team&apos;s outreach is performing.</p>
            </div>
            <div className="inline-flex rounded-xl border border-gray-200/80 bg-white p-1 shadow-sm dark:border-border dark:bg-card">
              {PERIODS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => setDays(p.days)}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-medium transition-all",
                    days === p.days
                      ? "bg-gray-900 text-white shadow-sm dark:bg-white dark:text-gray-900"
                      : "text-gray-600 hover:bg-gray-50 hover:text-gray-950 dark:text-muted-foreground dark:hover:bg-muted",
                  )}
                >
                  Last {p.label}
                </button>
              ))}
            </div>
          </div>

          {!workspaceId || (isLoading && !data) ? (
            <div className="py-24">
              <SectionLoader />
            </div>
          ) : error || !data ? (
            <p className="py-24 text-center text-sm text-muted-foreground">Couldn&apos;t load insights. Refresh and try again.</p>
          ) : (
            <div className="mt-6 space-y-6">
              <div>
                <Kpis t={data.totals} p={data.previous} />
                <p className="mt-2 flex items-center gap-1 text-[11px] text-gray-400">
                  Compared with the previous {data.days} days <ArrowRight className="h-3 w-3" />{" "}
                  {credits(data.totals.credits)} spent this period
                </p>
              </div>
              <DailyChart data={data.daily} days={data.days} />
              <div className="grid gap-6 lg:grid-cols-2">
                <Funnel t={data.totals} />
                <Intents intents={data.intents} />
              </div>
              <Segments workspaceId={workspaceId} segments={data.segments} />
              <Agents agents={data.agents} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

InsightsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default InsightsPage;
