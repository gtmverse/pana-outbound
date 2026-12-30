/**
 * Live: what the team is doing right now.
 *
 * A control strip with one "station" per agent (status ring, one-line state,
 * work waiting between stations), then a live feed and a queues panel.
 * Polls /outbound/agents/live/ every 3s. Agents work in short scheduled runs,
 * so between runs a station says when it runs next instead of faking work.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import Head from "next/head";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Loader2, Pause, Pencil, Play, User } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { AGENTS, type AgentId } from "@/components/outbound/agents";
import { AgentTimeline } from "@/components/outbound/agent-timeline";
import { LiveProjects } from "@/components/outbound/live-projects";
import { pageTitle } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { errorMessage, outbound, type AgentStep, type AgentsLive, type LiveAgent } from "@/lib/outbound";
import { useAccess } from "@/lib/permissions";

const PIPELINE: AgentId[] = ["scout", "quill", "relay", "echo"];

const RING: Record<LiveAgent["status"], string> = {
  running: "#10b981",
  idle: "#e5e7eb",
  waiting: "#f59e0b",
  blocked: "#ef4444",
};

const STATUS_TEXT: Record<LiveAgent["status"], string> = {
  running: "text-emerald-600 dark:text-emerald-400",
  idle: "text-gray-400",
  waiting: "text-amber-600 dark:text-amber-400",
  blocked: "text-red-600 dark:text-red-400",
};

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function secondsUntil(iso: string | null, now: number): number | null {
  if (!iso) return null;
  return Math.round((new Date(iso).getTime() - now) / 1000);
}

function mmss(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function elapsed(since: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(since).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Ids that appeared since the previous poll (for a one-off animation). */
function useFresh(ids: string[]) {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const key = ids.join(",");
  useEffect(() => {
    if (seen.current === null) {
      if (ids.length) seen.current = new Set(ids);
      return;
    }
    const added = ids.filter((id) => !seen.current!.has(id));
    ids.forEach((id) => seen.current!.add(id));
    if (!added.length) return;
    setFresh(new Set(added));
    const t = setTimeout(() => setFresh(new Set()), 3600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return fresh;
}

/** One-line state under a station: what it's doing, or what's waiting for it. */
function stationLine(agent: LiveAgent): string {
  if (agent.current) {
    const p = agent.current.progress;
    const count = p?.total ? ` · ${p.done}/${p.total}` : "";
    return `${agent.current.label}${count}`;
  }
  if (agent.status === "blocked" || agent.status === "waiting") return agent.note || "Needs you";
  if (agent.id === "echo") {
    const toRead = agent.queue.find((q) => q.key === "to_read")?.count ?? 0;
    return toRead ? `${toRead} repl${toRead === 1 ? "y" : "ies"} to read` : "Listening for replies";
  }
  if (agent.capacity && agent.capacity.limit && agent.capacity.used >= agent.capacity.limit) {
    const scheduled = agent.queue.find((q) => q.key === "scheduled")?.count ?? 0;
    return `Daily limit reached${scheduled ? ` · ${scheduled} scheduled` : ""}`;
  }
  const first = agent.queue.find((q) => q.count > 0);
  return first ? `${first.count} ${first.label.toLowerCase()}` : "Nothing waiting";
}

/* ------------------------------------------------------------------ */
/* Station                                                             */
/* ------------------------------------------------------------------ */

function Station({ agent }: { agent: LiveAgent }) {
  const a = AGENTS[agent.id];
  const running = Boolean(agent.current);
  const p = agent.current?.progress;
  const pct = running ? (p?.total ? Math.max(4, Math.min(100, (p.done / p.total) * 100)) : null) : null;
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex w-[124px] shrink-0 flex-col items-center text-center" title={agent.note || undefined}>
      <div className="relative h-[72px] w-[72px]">
        {running ? <span className="absolute inset-1 animate-ping rounded-full bg-emerald-400/20 [animation-duration:2.2s]" /> : null}
        <svg viewBox="0 0 72 72" className={cn("absolute inset-0 -rotate-90", running && pct === null && "animate-spin [animation-duration:1.4s]")}>
          <circle cx="36" cy="36" r={r} fill="none" stroke="currentColor" strokeWidth="3" className="text-gray-100 dark:text-white/10" />
          <circle
            cx="36"
            cy="36"
            r={r}
            fill="none"
            stroke={RING[agent.status]}
            strokeWidth="3"
            strokeLinecap="round"
            // Indeterminate runs show a short spinning arc; otherwise progress (or a full ring).
            strokeDasharray={running && pct === null ? `${c * 0.22} ${c}` : `${(c * (pct ?? 100)) / 100} ${c}`}
            className="transition-all duration-700"
          />
        </svg>
        <span
          className={cn(
            "absolute inset-[9px] flex items-center justify-center rounded-full text-white shadow-md",
            a.fill,
            !running && agent.status === "idle" && "opacity-80 saturate-[0.85]",
          )}
        >
          <a.icon className="h-5 w-5" />
        </span>
        {agent.status !== "idle" ? (
          <span
            className="absolute right-1 top-1 h-3 w-3 rounded-full ring-2 ring-white dark:ring-card"
            style={{ background: RING[agent.status] }}
          />
        ) : null}
      </div>
      <p className="mt-2 text-sm font-semibold text-gray-950 dark:text-foreground">{a.name}</p>
      <p className="text-[11px] text-gray-400">{a.role}</p>
      <p className={cn("mt-1.5 line-clamp-2 min-h-[2rem] text-[11px] font-medium leading-snug", STATUS_TEXT[agent.status])}>
        {stationLine(agent)}
      </p>
    </div>
  );
}

/** The line between two stations: work waiting, and dots flowing while work moves. */
function Flow({ waiting, flowing }: { waiting: number; flowing: boolean }) {
  return (
    <div className="relative mt-[35px] h-px min-w-[40px] flex-1 self-start" aria-hidden>
      <div className="absolute inset-0 bg-gray-200 dark:bg-white/10" />
      {flowing || waiting > 0 ? (
        <div className="absolute inset-x-0 -top-[2px] h-[5px] overflow-hidden">
          {[0, 0.6, 1.2].map((delay) => (
            <span
              key={delay}
              className="absolute top-0 h-[5px] w-[5px] animate-[flow_1.8s_linear_infinite] rounded-full bg-primary/70"
              style={{ animationDelay: `${delay}s` }}
            />
          ))}
        </div>
      ) : null}
      {waiting > 0 ? (
        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[10px] font-semibold tabular-nums text-gray-700 shadow-sm dark:border-border dark:bg-card dark:text-foreground">
          {waiting} waiting
        </span>
      ) : null}
    </div>
  );
}

/** Countdown ring to the scheduler's next run. */
function NextRun({ next, interval, now }: { next: string | null; interval: number; now: number }) {
  const s = secondsUntil(next, now);
  if (s === null) return null;
  const left = Math.max(0, s);
  const frac = interval ? Math.min(1, left / interval) : 0;
  const r = 16;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 40 40" className="h-10 w-10 -rotate-90">
        <circle cx="20" cy="20" r={r} fill="none" stroke="currentColor" strokeWidth="3" className="text-gray-100 dark:text-white/10" />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${c * frac} ${c}`}
          className="transition-all duration-1000 ease-linear"
        />
      </svg>
      <div className="leading-tight">
        <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-gray-400">Next run</p>
        <p className="text-sm font-semibold tabular-nums text-gray-950 dark:text-foreground">{left > 0 ? mmss(left) : "now"}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Feed + right column                                                 */
/* ------------------------------------------------------------------ */

function Running({ agents, now }: { agents: LiveAgent[]; now: number }) {
  const running = agents.filter((a) => a.current);
  if (!running.length) return null;
  return (
    <div className="space-y-2">
      {running.map((agent) => {
        const a = AGENTS[agent.id];
        const cur = agent.current!;
        const pct = cur.progress?.total ? Math.min(100, (cur.progress.done / cur.progress.total) * 100) : null;
        return (
          <div key={agent.id} className={cn("rounded-xl px-3.5 py-3", a.tint)}>
            <div className="flex items-center gap-2 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              <span className={cn("font-semibold", a.text)}>{a.name}</span>
              <span className="text-gray-600 dark:text-muted-foreground">{cur.label}</span>
              <span className="ml-auto tabular-nums text-gray-400">{elapsed(cur.started_at, now)}</span>
            </div>
            {cur.detail ? <p className="mt-1 truncate text-sm text-gray-900 dark:text-foreground">{cur.detail}</p> : null}
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/70 dark:bg-black/20">
              {pct !== null ? (
                <div className={cn("h-1 rounded-full transition-all duration-700", a.fill)} style={{ width: `${pct}%` }} />
              ) : (
                <div className={cn("h-1 w-1/3 animate-[agentscan_1.6s_ease-in-out_infinite] rounded-full", a.fill)} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Queues({ agents, now }: { agents: LiveAgent[]; now: number }) {
  return (
    <div className="divide-y divide-gray-100 dark:divide-border">
      {agents.map((agent) => {
        const a = AGENTS[agent.id];
        return (
          <div key={agent.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white", a.fill)} title={a.name}>
              <a.icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {agent.queue.map((q) => (
                  <span key={q.key} className="inline-flex items-baseline gap-1 text-xs text-gray-500 dark:text-muted-foreground">
                    <span className={cn("text-sm font-semibold tabular-nums", q.count ? "text-gray-950 dark:text-foreground" : "text-gray-300")}>
                      {q.count}
                    </span>
                    {q.label.toLowerCase()}
                  </span>
                ))}
              </div>
              {agent.capacity ? (
                <div className="mt-2">
                  <div className="flex justify-between text-[11px] text-gray-400">
                    <span>Sent today</span>
                    <span className="tabular-nums">
                      {agent.capacity.used} / {agent.capacity.limit}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                    <div
                      className={cn("h-1.5 rounded-full", a.fill)}
                      style={{ width: `${agent.capacity.limit ? Math.min(100, (agent.capacity.used / agent.capacity.limit) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              ) : null}
              {agent.last_run ? (
                <p className="mt-1.5 truncate text-[11px] text-gray-400">
                  Last run:{" "}
                  <span className={agent.last_run.status === "failed" ? "text-red-500" : "text-gray-600 dark:text-muted-foreground"}>
                    {agent.last_run.result || agent.last_run.label}
                  </span>{" "}
                  · {ago(agent.last_run.finished_at, now)}
                </p>
              ) : null}
              {agent.last_run?.steps?.length ? <RunSteps steps={agent.last_run.steps} cost={agent.last_run.cost_usd} /> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The steps an agent took on its last run: what it searched, read and checked. */
function RunSteps({ steps, cost }: { steps: AgentStep[]; cost?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="text-[11px] font-medium text-gray-500 underline-offset-2 hover:underline dark:text-muted-foreground"
      >
        {open ? "Hide" : "Show"} {steps.length} step{steps.length === 1 ? "" : "s"}
        {typeof cost === "number" && cost > 0 ? ` · $${cost.toFixed(cost < 0.01 ? 3 : 2)}` : ""}
      </button>
      {open ? (
        <ol className="mt-1 space-y-0.5 border-l border-gray-200 pl-3 dark:border-border">
          {steps.map((s, i) => (
            <li key={`${s.at}-${i}`} className="text-[11px] text-gray-600 dark:text-muted-foreground">
              {s.text}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function Dot({ id }: { id: AgentId | "you" }) {
  if (id === "you") {
    return (
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gray-900 text-white dark:bg-white dark:text-gray-900" title="You">
        <User className="h-2.5 w-2.5" />
      </span>
    );
  }
  const a = AGENTS[id];
  return (
    <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-white", a.fill)} title={a.name}>
      <a.icon className="h-2.5 w-2.5" />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function LivePage() {
  const workspaceId = useWorkspaceId() as string | undefined;
  const now = useNow();
  const [toggling, setToggling] = useState(false);
  const canPause = useAccess().can("segments", "edit");
  const { data, error, mutate } = useSWR<AgentsLive>(
    workspaceId ? ["outbound-agents-live", workspaceId] : null,
    () => outbound.getAgentsLive(workspaceId as string),
    { refreshInterval: 3000, errorRetryInterval: 5000 },
  );
  const handoffIds = useMemo(() => (data?.handoffs ?? []).map((h) => h.id), [data]);
  const fresh = useFresh(handoffIds);

  if (!workspaceId || (!data && !error)) return <SectionLoader />;
  if (!data) return <div className="p-8 text-sm text-muted-foreground">Couldn&apos;t reach the team. Retrying…</div>;

  const byId = Object.fromEntries(data.agents.map((a) => [a.id, a])) as Record<AgentId, LiveAgent>;
  const nextRun = data.scheduler.next_tick_at;
  const queueCount = (id: AgentId, keys: string[]) =>
    byId[id].queue.filter((q) => keys.includes(q.key)).reduce((t, q) => t + q.count, 0);
  // Work waiting at a station, shown on the line leading into it.
  const waitingInto: Record<string, number> = {
    quill: queueCount("quill", ["to_write"]),
    relay: queueCount("relay", ["due_now"]),
    echo: queueCount("echo", ["to_read"]),
  };
  const flowingInto = (from: AgentId, to: AgentId) =>
    Boolean(byId[from].current) || data.handoffs.some((h) => h.from === from && h.to === to && fresh.has(h.id));

  const working = data.summary.working;
  const blockedAgents = data.agents.filter((a) => a.status === "blocked");
  const headline = data.paused
    ? "The team is paused"
    : working
      ? `${working} agent${working === 1 ? " is" : "s are"} working`
      : blockedAgents.length
        ? `${blockedAgents.map((a) => AGENTS[a.id].name).join(" and ")} ${blockedAgents.length === 1 ? "is" : "are"} blocked`
        : "Everyone is between runs";

  const togglePause = async () => {
    const pausing = !data.paused;
    if (pausing && !window.confirm("Pause the whole team? Every live segment stops until you resume.")) return;
    setToggling(true);
    try {
      const updated = await outbound.setTeamPaused(workspaceId, pausing);
      await mutate(updated, false);
      if (updated.paused === pausing) toast.success(pausing ? "Team paused" : "Team resumed");
      else if (!(updated.problems ?? []).length) toast(pausing ? "Nothing to pause right now" : "Nothing to resume right now");
      (updated.problems ?? []).slice(0, 3).forEach((msg) => toast(msg, { icon: "⚠️" }));
    } catch (err) {
      toast.error(errorMessage(err, "That didn't work. Try again."));
    } finally {
      setToggling(false);
    }
  };

  return (
    <>
      <Head>
        <title>{pageTitle("Live")}</title>
      </Head>
      <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          {/* Control strip */}
          <section className="relative overflow-hidden rounded-3xl border border-gray-200/80 bg-white shadow-sm dark:border-border dark:bg-card">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgb(0_0_0/0.045)_1px,transparent_0)] [background-size:18px_18px] dark:bg-[radial-gradient(circle_at_1px_1px,rgb(255_255_255/0.06)_1px,transparent_0)]" />

            <div className="relative flex flex-wrap items-center justify-between gap-4 px-6 pt-5">
              <div>
                <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400">
                  <span className="relative flex h-2 w-2">
                    {!data.paused && !blockedAgents.length ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /> : null}
                    <span className={cn("relative inline-flex h-2 w-2 rounded-full", data.paused || blockedAgents.length ? "bg-amber-500" : "bg-emerald-500")} />
                  </span>
                  Live
                </p>
                <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground">{headline}</h1>
                {blockedAgents.length && !data.paused ? (
                  <p className="max-w-xl text-xs text-red-700 dark:text-red-400">{blockedAgents[0].note}</p>
                ) : null}
                {data.summary.waiting_on_you ? (
                  <Link href={workspacePath(workspaceId, "/for-you")} className="text-xs font-medium text-amber-700 hover:underline dark:text-amber-400">
                    {data.summary.waiting_on_you} thing{data.summary.waiting_on_you === 1 ? "" : "s"} waiting on you →
                  </Link>
                ) : blockedAgents.length && !data.paused ? null : (
                  <p className="text-xs text-muted-foreground">Nothing waiting on you.</p>
                )}
              </div>
              <div className="flex items-center gap-4">
                {!data.paused ? <NextRun next={nextRun} interval={data.scheduler.interval_seconds} now={now} /> : null}
                <Button asChild size="sm" variant="outline" className="gap-1.5 bg-white dark:bg-card">
                  <Link href={workspacePath(workspaceId, "/project")}><Pencil className="h-3.5 w-3.5" /> Edit project</Link>
                </Button>
                {canPause ? (
                <Button
                  size="sm"
                  variant={data.paused ? "default" : "outline"}
                  className={cn("gap-1.5", !data.paused && "bg-white dark:bg-card")}
                  disabled={toggling}
                  onClick={() => void togglePause()}
                >
                  {toggling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : data.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {data.paused ? "Resume team" : "Pause team"}
                </Button>
                ) : null}
              </div>
            </div>

            <div className="relative overflow-x-auto px-6 pb-6 pt-7">
              <div className="flex min-w-[760px] items-start">
                <Station agent={byId.atlas} />
                <div className="mx-4 flex h-[72px] items-center" aria-hidden>
                  <div className="h-full w-px bg-gray-200 dark:bg-white/10" />
                </div>
                {PIPELINE.map((id, i) => (
                  <div key={id} className="contents">
                    {i > 0 ? <Flow waiting={waitingInto[id] ?? 0} flowing={flowingInto(PIPELINE[i - 1], id)} /> : null}
                    <Station agent={byId[id]} />
                  </div>
                ))}
              </div>
            </div>
          </section>

          {data.paused ? (
            <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
              Nothing is found, written or sent until you resume. Echo still reads replies that come in.
            </div>
          ) : null}

          <LiveProjects workspaceId={workspaceId} canPause={canPause} onChanged={() => mutate()} />

          {/* Feed + queues */}
          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="flex flex-col rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Live feed</h2>
                <p className="text-xs text-muted-foreground">Everything the team does, as it happens.</p>
              </div>
              {data.agents.some((a) => a.current) ? (
                <div className="mb-5">
                  <Running agents={data.agents} now={now} />
                </div>
              ) : null}
              {/* Fills the card down to the bottom of the queues column (at least 560px), scrolling inside. */}
              <div className="relative min-h-[560px] flex-1">
                <div className="absolute inset-0">
                  <AgentTimeline workspaceId={workspaceId} compact fill pageSize={25} refreshMs={4000} />
                </div>
              </div>
            </section>

            <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
              <section className="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
                <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Queues</h2>
                <p className="mb-4 text-xs text-muted-foreground">Work waiting for each agent.</p>
                <Queues agents={data.agents} now={now} />
              </section>

              {data.handoffs.length ? (
                <section className="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
                  <h2 className="mb-3 text-sm font-semibold text-gray-950 dark:text-foreground">Latest handoffs</h2>
                  <ul className="space-y-2.5">
                    {data.handoffs.slice(0, 5).map((h) => (
                      <li
                        key={h.id}
                        className={cn(
                          "flex items-start gap-2 rounded-lg text-xs transition-colors duration-1000",
                          fresh.has(h.id) && "animate-in fade-in slide-in-from-top-1 bg-primary/5",
                        )}
                      >
                        <span className="mt-0.5 flex shrink-0 items-center">
                          <Dot id={h.from} />
                          <span className="mx-0.5 text-gray-300">→</span>
                          <Dot id={h.to} />
                        </span>
                        <span className="min-w-0 flex-1 text-gray-700 dark:text-foreground">
                          <span className="line-clamp-2">{h.text}</span>
                          <span className="text-gray-400">{ago(h.at, now)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </aside>
          </div>
        </div>
      </div>
    </>
  );
}

LivePage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default LivePage;
