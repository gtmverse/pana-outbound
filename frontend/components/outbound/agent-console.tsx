/**
 * The agent's home: what it is doing, what it needs from you, and a command box
 * to steer it in plain language. Replaces the old KPI-grid dashboard.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowRight,
  ArrowUp,
  Check,
  CircleAlert,
  Loader2,
  MessageSquare,
  Pause,
  PenLine,
  Play,
  Send,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import {
  errorMessage,
  formatCredits,
  outbound,
  type AgentCommandResult,
  type Overview,
  type OverviewSegment,
} from "@/lib/outbound";
import {
  AddCreditsCard,
  ConnectMailboxCard,
  HotLeadsList,
  PerformanceBadge,
  ReplyDecision,
  money,
  percent,
  timeAgo,
} from "@/components/outbound/agent";
import {
  AGENTS,
  AgentAvatar,
  STATUS_DOT,
  STATUS_LABEL,
  actionAgent,
  activityAgent,
  agentStates,
  type AgentState,
} from "@/components/outbound/agents";
import { AgentTimeline } from "@/components/outbound/agent-timeline";
import { useAccess } from "@/lib/permissions";

/* ------------------------------------------------------------------ */
/* Orb                                                                 */
/* ------------------------------------------------------------------ */

export function AgentOrb({ live, size = "lg" }: { live: boolean; size?: "sm" | "lg" }) {
  const dim = size === "lg" ? "h-14 w-14" : "h-9 w-9";
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center", dim)}>
      {live ? (
        <>
          <span className="absolute inset-0 animate-ping rounded-full bg-primary/20 [animation-duration:2.4s]" />
          <span className="absolute -inset-1 rounded-full bg-gradient-to-tr from-primary/30 via-fuchsia-400/20 to-sky-400/30 blur-md" />
        </>
      ) : null}
      <span
        className={cn(
          "relative flex items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-lg shadow-primary/25",
          dim,
        )}
      >
        <Sparkles className={size === "lg" ? "h-6 w-6" : "h-4 w-4"} />
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Command box                                                         */
/* ------------------------------------------------------------------ */

const SUGGESTIONS = [
  "How is it going?",
  "Also target HR heads at mid-size companies",
  "Pause the weakest segment",
  "Let me approve replies before they're sent",
];

type Turn = { id: number; text: string; result?: AgentCommandResult; error?: string };

// The conversation survives closing the ⌘K dialog or leaving the page.
const conversations = new Map<string, Turn[]>();

export function AgentCommand({
  workspaceId,
  onChanged,
  autoFocus,
  hideSuggestions,
}: {
  workspaceId: string;
  onChanged: () => void;
  autoFocus?: boolean;
  hideSuggestions?: boolean;
}) {
  const [text, setText] = useState("");
  const [turns, setTurnsState] = useState<Turn[]>(() => conversations.get(workspaceId) ?? []);
  const setTurns = (update: (t: Turn[]) => Turn[]) =>
    setTurnsState((prev) => {
      const next = update(prev);
      conversations.set(workspaceId, next);
      return next;
    });
  const [busy, setBusy] = useState(false);
  const canCommand = useAccess().can("segments", "edit");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const send = async (raw: string) => {
    const value = raw.trim();
    if (!value || busy) return;
    const id = Date.now();
    setTurns((t) => [...t.slice(-2), { id, text: value }]);
    setText("");
    setBusy(true);
    try {
      const result = await outbound.agentCommand(workspaceId, value);
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, result } : x)));
      if (result.actions?.some((a) => a.type !== "none" && a.ok)) onChanged();
    } catch (err) {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, error: errorMessage(err, "The agent couldn't do that. Try again.") } : x)));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  if (!canCommand) {
    return (
      <p className="rounded-xl border border-dashed border-gray-200 px-4 py-3 text-sm text-muted-foreground dark:border-border">
        You have view-only access. Ask a member or admin to give the team instructions.
      </p>
    );
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };

  return (
    <div>
      {turns.length > 0 ? (
        <ul className="mb-3 space-y-3">
          {turns.map((t) => (
            <li key={t.id} className="space-y-2">
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-md bg-gray-900 px-3.5 py-2 text-sm text-white dark:bg-white dark:text-gray-900">
                  {t.text}
                </p>
              </div>
              <div className="flex gap-2.5">
                <AgentAvatar id="atlas" size="sm" working={!t.result && !t.error} />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                    Atlas <span className="font-normal text-gray-400">· Strategist</span>
                  </p>
                  {!t.result && !t.error ? (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Briefing the team…
                    </p>
                  ) : t.error ? (
                    <p className="text-sm text-red-600">{t.error}</p>
                  ) : (
                    <>
                      <p className="text-sm leading-relaxed text-gray-800 dark:text-foreground">{t.result!.reply}</p>
                      {t.result!.actions?.filter((a) => a.type !== "none").length ? (
                        <ul className="mt-2 flex flex-wrap gap-1.5">
                          {t.result!.actions
                            .filter((a) => a.type !== "none")
                            .map((a, i) => (
                              <li
                                key={i}
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                                  a.ok
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
                                    : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300",
                                )}
                              >
                                <AgentAvatar id={actionAgent(a)} size="xs" />
                                <span className="font-semibold">{AGENTS[actionAgent(a)].name}</span>
                                {a.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                                {a.campaign_id ? (
                                  <Link href={workspacePath(workspaceId, `/autopilot/${a.campaign_id}`)} className="hover:underline">
                                    {a.label}
                                  </Link>
                                ) : (
                                  a.label
                                )}
                              </li>
                            ))}
                        </ul>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <form
        onSubmit={onSubmit}
        className="group relative rounded-2xl border border-gray-200 bg-white shadow-sm transition-shadow focus-within:border-primary/40 focus-within:shadow-md focus-within:ring-4 focus-within:ring-primary/10 dark:border-border dark:bg-card"
      >
        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(text);
            }
          }}
          placeholder="Message your team: ask a question or tell them what to change…"
          className="block max-h-40 min-h-[52px] w-full resize-none bg-transparent px-4 py-3.5 pr-14 text-sm outline-none placeholder:text-gray-400"
        />
        <button
          type="submit"
          disabled={!text.trim() || busy}
          aria-label="Send to agent"
          className="absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-xl bg-gray-900 text-white transition-all hover:bg-gray-700 disabled:bg-gray-200 disabled:text-gray-400 dark:bg-white dark:text-gray-900 dark:disabled:bg-muted"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </form>
      {turns.length === 0 && !hideSuggestions ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void send(s)}
              disabled={busy}
              className="rounded-full border border-gray-200 bg-white/70 px-3 py-1 text-xs text-gray-600 transition-colors hover:border-gray-300 hover:bg-white hover:text-gray-900 dark:border-border dark:bg-card dark:text-muted-foreground"
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

function narrative(o: Overview): { title: string; body: string; live: boolean } {
  const c = o.counts ?? { prospects: 0, emailed: 0, replies: 0, hot_leads: 0, meetings: 0 };
  const active = (o.segments ?? []).filter((s) => s.status === "active").length;
  const blocker = o.blocker || (o.mailboxes_connected === 0 ? "mailbox" : "");
  if (blocker === "mailbox")
    return { live: false, title: "The team is ready to send", body: "Prospects are found and emails are written. Connect a mailbox and Relay starts sending from your own address." };
  if (blocker === "credits")
    return { live: false, title: "The team has paused: out of credits", body: "Top up and everyone picks up exactly where they stopped." };
  if (!active)
    return { live: false, title: "The team is paused", body: "Every segment is paused. Resume one below, or tell us who to target next." };
  const parts = [
    `${c.prospects.toLocaleString()} prospects found`,
    `${c.emailed.toLocaleString()} emails sent`,
    `${c.replies.toLocaleString()} ${c.replies === 1 ? "reply" : "replies"}`,
  ];
  const hot = c.hot_leads ? ` ${c.hot_leads} of them want${c.hot_leads === 1 ? "s" : ""} to talk.` : "";
  return {
    live: true,
    title: `5 agents working ${active} segment${active === 1 ? "" : "s"}${o.profile?.company_name ? ` for ${o.profile.company_name}` : ""}`,
    body: `So far: ${parts.join(", ")}.${hot} I keep moving the team's effort toward whoever replies.`,
  };
}

function Funnel({ overview }: { overview: Overview }) {
  const c = overview.counts ?? { prospects: 0, emailed: 0, replies: 0, hot_leads: 0, meetings: 0 };
  const steps = [
    { label: "Found", value: c.prospects },
    { label: "Emailed", value: c.emailed },
    { label: "Replied", value: c.replies },
    { label: "Hot leads", value: c.hot_leads, accent: true },
    { label: "Meetings", value: c.meetings, accent: true },
  ];
  return (
    <div className="flex flex-wrap items-stretch gap-y-3 rounded-2xl border border-gray-200/80 bg-white px-2 py-3 dark:border-border dark:bg-card">
      {steps.map((s, i) => (
        <div key={s.label} className="flex min-w-[96px] flex-1 items-center">
          <div className="flex-1 px-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{s.label}</p>
            <p className={cn("mt-0.5 text-2xl font-semibold tabular-nums tracking-tight", s.accent && s.value ? "text-primary" : "text-gray-950 dark:text-foreground")}>
              {(s.value ?? 0).toLocaleString()}
            </p>
          </div>
          {i < steps.length - 1 ? <ArrowRight className="h-3.5 w-3.5 shrink-0 text-gray-300" /> : null}
        </div>
      ))}
      <div className="flex min-w-[150px] flex-1 flex-col justify-center border-l border-gray-100 px-4 dark:border-border">
        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">Credits</p>
        <p className="mt-0.5 text-sm text-gray-700 dark:text-foreground">
          <span className="font-semibold tabular-nums">{formatCredits(overview.credits?.available)}</span> left
        </p>
        <p className="text-[11px] text-muted-foreground">{money(overview.cost_per_hot_lead)} per hot lead</p>
      </div>
    </div>
  );
}

function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">{title}</h2>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function SegmentCard({ workspaceId, seg, onChanged }: { workspaceId: string; seg: OverviewSegment; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const paused = seg.status === "paused";
  const toggle = async () => {
    setBusy(true);
    try {
      if (paused) await outbound.resumeCampaign(workspaceId, seg.campaign_id);
      else await outbound.pauseCampaign(workspaceId, seg.campaign_id);
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the segment."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cn("group rounded-2xl border bg-white p-4 transition-all hover:shadow-sm dark:bg-card", paused ? "border-dashed border-gray-200 dark:border-border" : "border-gray-200/80 dark:border-border")}>
      <div className="flex items-start justify-between gap-2">
        <Link href={workspacePath(workspaceId, `/autopilot/${seg.campaign_id}`)} className="min-w-0">
          <p className={cn("line-clamp-2 text-sm font-semibold hover:underline", paused ? "text-gray-500" : "text-gray-950 dark:text-foreground")}>
            {seg.name}
          </p>
        </Link>
        {seg.status === "active" || paused ? (
          <button
            type="button"
            onClick={toggle}
            disabled={busy}
            title={paused ? "Resume" : "Pause"}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-muted"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </button>
        ) : null}
      </div>
      <p className="mt-1 line-clamp-2 min-h-[2rem] text-xs text-muted-foreground" title={seg.pause_reason || seg.description}>
        {paused && seg.pause_reason ? seg.pause_reason : seg.description}
      </p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <PerformanceBadge performance={seg.performance} status={seg.status} />
        {seg.fit_score !== null && seg.fit_score !== undefined ? (
          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground" title="How well this segment fits your offer">
            <span className="h-1 w-10 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
              <span className="block h-1 rounded-full bg-gradient-to-r from-primary to-fuchsia-500" style={{ width: `${seg.fit_score}%` }} />
            </span>
            {seg.fit_score}% fit
          </span>
        ) : null}
      </div>
      <dl className="mt-3 grid grid-cols-4 gap-1 border-t border-gray-100 pt-3 text-center dark:border-border">
        {[
          ["Sent", seg.sent ?? 0],
          ["Replies", seg.replies ?? 0],
          ["Hot", seg.hot_leads ?? 0],
          ["Rate", percent(seg.reply_rate)],
        ].map(([k, v]) => (
          <div key={k as string}>
            <dt className="text-[10px] uppercase tracking-wide text-gray-400">{k}</dt>
            <dd className="text-sm font-semibold tabular-nums text-gray-900 dark:text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function AgentCard({ state }: { state: AgentState }) {
  const a = AGENTS[state.id];
  const working = state.status === "working";
  return (
    <div
      className={cn(
        "group relative flex flex-col gap-3 overflow-hidden rounded-2xl border bg-white/80 p-3.5 backdrop-blur transition-all hover:-translate-y-0.5 hover:shadow-md dark:bg-card/80",
        state.status === "blocked"
          ? "border-red-200 dark:border-red-900/50"
          : state.status === "waiting"
            ? "border-amber-200 dark:border-amber-900/50"
            : "border-gray-200/80 dark:border-border",
      )}
    >
      {working ? (
        <span className={cn("pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r opacity-80", a.gradient)}>
          <span className="absolute inset-y-0 w-1/3 animate-[agentscan_2.4s_ease-in-out_infinite] bg-white/70" />
        </span>
      ) : null}
      <div className="flex items-center gap-2.5">
        <AgentAvatar id={state.id} working={working} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-sm font-semibold text-gray-950 dark:text-foreground">{a.name}</p>
          <p className="text-[11px] text-muted-foreground">{a.role}</p>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-gray-500">
          <span className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[state.status], working && "animate-pulse")} />
          {STATUS_LABEL[state.status]}
        </span>
      </div>
      <p className="line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-gray-600 dark:text-muted-foreground">
        {state.doing}
        {working ? <span className="ml-0.5 inline-block animate-pulse">…</span> : null}
      </p>
      <div className="flex items-center justify-between border-t border-gray-100 pt-2.5 text-[11px] dark:border-border">
        <span className={cn("rounded-full px-2 py-0.5 font-medium", a.tint, a.text)}>{state.stat}</span>
        <span className="text-gray-400">{state.lastAt ? timeAgo(state.lastAt) : "—"}</span>
      </div>
    </div>
  );
}

function NeedsYou({ workspaceId, overview, onChanged }: { workspaceId: string; overview: Overview; onChanged: () => void }) {
  const blocker = overview.blocker || (overview.mailboxes_connected === 0 ? "mailbox" : "");
  const { data: drafts, mutate } = useSWR(
    ["outbound-replies", workspaceId, "draft_ready"],
    () => outbound.listReplies(workspaceId, { action: "draft_ready" }),
    { shouldRetryOnError: false, refreshInterval: 30000 },
  );
  const failedSegments = (overview.segments ?? []).filter((s) => s.status === "paused" && s.pause_reason && !s.pause_reason.startsWith("Paused by optimizer"));
  const count = (blocker ? 1 : 0) + (drafts?.length ?? 0) + failedSegments.length;

  return (
    <Section
      title="Needs you"
      hint={count ? `${count} thing${count === 1 ? "" : "s"} the team can't do without you` : undefined}
    >
      {count === 0 ? (
        <div className="flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 px-4 py-4 dark:border-border">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30">
            <Check className="h-4 w-4" />
          </span>
          <p className="text-sm text-muted-foreground">Nothing needs you right now. The team will ask here when it does.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {blocker === "mailbox" ? <ConnectMailboxCard workspaceId={workspaceId} /> : null}
          {blocker === "credits" ? <AddCreditsCard workspaceId={workspaceId} /> : null}
          {failedSegments.map((s) => (
            <div key={s.campaign_id} className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium text-gray-900 dark:text-foreground">&ldquo;{s.name}&rdquo; is paused</p>
                <p className="text-gray-600 dark:text-muted-foreground">{s.pause_reason}</p>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link href={workspacePath(workspaceId, `/autopilot/${s.campaign_id}`)}>Open</Link>
              </Button>
            </div>
          ))}
          {drafts?.length ? (
            <div className="rounded-2xl border border-gray-200/80 bg-white px-4 dark:border-border dark:bg-card">
              <ul className="divide-y divide-gray-100 dark:divide-border">
                {drafts.slice(0, 5).map((r) => (
                  <ReplyDecision
                    key={r.id}
                    compact
                    workspaceId={workspaceId}
                    id={r.id}
                    name={r.lead?.name || r.lead?.email || "Prospect"}
                    subtitle={[r.lead?.title, r.lead?.company].filter(Boolean).join(" at ")}
                    intent={r.intent}
                    summary={r.summary}
                    action={r.action}
                    draft={r.draft}
                    receivedAt={r.received_at}
                    onChanged={() => {
                      mutate();
                      onChanged();
                    }}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Console                                                             */
/* ------------------------------------------------------------------ */

export function AgentConsole({
  workspaceId,
  overview,
  onChanged,
  onEdit,
}: {
  workspaceId: string;
  overview: Overview;
  onChanged: () => void;
  onEdit?: () => void;
}) {
  const story = narrative(overview);
  const segments = overview.segments ?? [];
  const hotLeads = (overview.hot_leads ?? []).filter((l) => l.action !== "draft_ready");
  const { data: drafts } = useSWR(
    ["outbound-replies", workspaceId, "draft_ready"],
    () => outbound.listReplies(workspaceId, { action: "draft_ready" }),
    { shouldRetryOnError: false, refreshInterval: 30000 },
  );
  // Live state (what each agent is doing this second) refines the summary cards.
  const { data: live } = useSWR(
    ["outbound-agents-live", workspaceId],
    () => outbound.getAgentsLive(workspaceId),
    { refreshInterval: 5000, shouldRetryOnError: false },
  );
  const LIVE_STATUS = { running: "working", idle: "idle", waiting: "waiting", blocked: "blocked" } as const;
  const crew: AgentState[] = agentStates(overview, { drafts: drafts?.length ?? 0, job: overview.job }).map((st) => {
    const l = live?.agents?.find((a) => a.id === st.id);
    if (!l) return st;
    return {
      ...st,
      status: LIVE_STATUS[l.status] ?? st.status,
      doing: l.current
        ? [l.current.label, l.current.detail].filter(Boolean).join(": ")
        : l.note || st.doing,
      lastAt: l.recent?.[0]?.at ?? st.lastAt,
    };
  });

  return (
    <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
        {/* Hero: the team, its lead speaking, and the command box */}
        <div className="relative overflow-hidden rounded-3xl border border-gray-200/80 bg-white p-6 shadow-sm dark:border-border dark:bg-card sm:p-7">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gradient-to-br from-violet-400/15 via-primary/10 to-transparent blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 left-1/4 h-72 w-72 rounded-full bg-gradient-to-tr from-sky-400/10 via-emerald-300/10 to-transparent blur-3xl" />

          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400">
                Your outbound team
                {story.live ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
                  </span>
                ) : null}
              </p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">{story.title}</h1>
            </div>
            {onEdit ? (
              <Button variant="ghost" size="sm" className="hidden shrink-0 text-muted-foreground sm:inline-flex" onClick={onEdit}>
                Change website
              </Button>
            ) : null}
          </div>

          {/* Atlas briefs you */}
          <div className="relative mt-4 flex items-start gap-3">
            <AgentAvatar id="atlas" size="md" working={story.live} />
            <div className="min-w-0 max-w-3xl rounded-2xl rounded-tl-md border border-violet-100 bg-violet-50/60 px-3.5 py-2.5 dark:border-violet-900/40 dark:bg-violet-950/20">
              <p className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                Atlas <span className="font-normal text-gray-400">· Strategist, leads the team</span>
              </p>
              <p className="mt-0.5 text-sm leading-relaxed text-gray-700 dark:text-foreground">{story.body}</p>
            </div>
          </div>

          {/* The crew */}
          <div className="relative mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {crew.map((st) => (
              <Link key={st.id} href={workspacePath(workspaceId, "/live")} className="block">
                <AgentCard state={st} />
              </Link>
            ))}
          </div>

          <div className="relative mt-5">
            <AgentCommand workspaceId={workspaceId} onChanged={onChanged} />
          </div>
        </div>

        <div className="mt-5">
          <Funnel overview={overview} />
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-8">
            <NeedsYou workspaceId={workspaceId} overview={overview} onChanged={onChanged} />

            {hotLeads.length ? (
              <Section
                title="Hot leads"
                hint="People who want to talk. Echo has answered them for you."
                action={
                  <Button asChild size="sm" variant="ghost" className="text-muted-foreground">
                    <Link href={workspacePath(workspaceId, "/replies")}>
                      All replies <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                }
              >
                <div className="rounded-2xl border border-gray-200/80 bg-white px-4 py-3 dark:border-border dark:bg-card">
                  <HotLeadsList workspaceId={workspaceId} leads={hotLeads} onChanged={onChanged} />
                </div>
              </Section>
            ) : null}

            <Section
              title="Segments"
              hint="Scout finds people in each segment; Atlas moves effort to segments that reply and pauses the rest."
              action={
                <Button asChild size="sm" variant="ghost" className="text-muted-foreground">
                  <Link href={workspacePath(workspaceId, "/autopilot")}>
                    Manage <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              }
            >
              {segments.length ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {segments.map((seg) => (
                    <SegmentCard key={seg.campaign_id} workspaceId={workspaceId} seg={seg} onChanged={onChanged} />
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No segments yet. Tell the team who to target above.</p>
              )}
            </Section>
          </div>

          <aside className="lg:sticky lg:top-6 lg:self-start">
            <Section title="Team activity">
              <AgentTimeline workspaceId={workspaceId} fallback={overview.activity} live={story.live} compact maxHeight={600} />
            </Section>
          </aside>
        </div>
      </div>
    </div>
  );
}
