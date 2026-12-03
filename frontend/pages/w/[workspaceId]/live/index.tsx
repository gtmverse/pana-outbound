/**
 * Live: what each agent is doing right now.
 *
 * Polls /outbound/agents/live/ every 3s. Agents work in short runs on a
 * schedule, so between runs a lane shows "Idle · next run in 0:18" instead of
 * pretending to work. New events and handoffs animate in as they appear.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import Head from "next/head";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ArrowRight, Clock, Loader2, Pause, Play, Radio, User } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { AGENTS, AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { pageTitle } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { errorMessage, outbound, type AgentsLive, type LiveAgent, type LiveHandoff } from "@/lib/outbound";

const STATUS: Record<LiveAgent["status"], { label: string; dot: string; text: string; ring: string }> = {
  running: { label: "Working", dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300", ring: "ring-emerald-200 dark:ring-emerald-900/50" },
  idle: { label: "Idle", dot: "bg-gray-300 dark:bg-gray-600", text: "text-gray-500", ring: "ring-gray-200/80 dark:ring-border" },
  waiting: { label: "Needs you", dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-300", ring: "ring-amber-200 dark:ring-amber-900/50" },
  blocked: { label: "Blocked", dot: "bg-red-500", text: "text-red-600 dark:text-red-300", ring: "ring-red-200 dark:ring-red-900/50" },
};

/** The pipeline order work flows through (Atlas oversees it from above). */
const PIPELINE: AgentId[] = ["scout", "quill", "relay", "echo"];

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** "in 0:18", or "any moment now" once the scheduled time has passed. */
function countdown(target: string | null, now: number): string {
  if (!target) return "";
  const s = Math.round((new Date(target).getTime() - now) / 1000);
  if (s <= 0) return "any moment now";
  const m = Math.floor(s / 60);
  return `in ${m}:${String(s % 60).padStart(2, "0")}`;
}

function elapsed(since: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(since).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Remember ids seen on the previous poll, so new ones can animate in. */
function useFreshIds(ids: string[]) {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const key = ids.join(",");
  useEffect(() => {
    if (seen.current === null) {
      if (!ids.length) return; // still loading
      seen.current = new Set(ids); // first data: nothing is "new"
      return;
    }
    const added = ids.filter((id) => !seen.current!.has(id));
    ids.forEach((id) => seen.current!.add(id));
    if (added.length) {
      setFresh(new Set(added));
      const t = setTimeout(() => setFresh(new Set()), 4000);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return fresh;
}

function Who({ id, size = "sm" }: { id: LiveHandoff["from"]; size?: "xs" | "sm" }) {
  if (id === "you") {
    return (
      <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-gray-900 text-white ring-2 ring-white dark:bg-white dark:text-gray-900 dark:ring-card", size === "xs" ? "h-5 w-5" : "h-7 w-7")}>
        <User className={size === "xs" ? "h-2.5 w-2.5" : "h-3.5 w-3.5"} />
      </span>
    );
  }
  return <AgentAvatar id={id} size={size} />;
}

function NowBox({ agent, nextRun, now }: { agent: LiveAgent; nextRun: string | null; now: number }) {
  const a = AGENTS[agent.id];
  if (agent.current) {
    const p = agent.current.progress;
    const pct = p && p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : null;
    return (
      <div className={cn("rounded-xl px-3 py-2.5", a.tint)}>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          <span className={a.text}>{agent.current.label}</span>
          <span className="ml-auto font-normal tabular-nums text-gray-400">{elapsed(agent.current.started_at, now)}</span>
        </div>
        {agent.current.detail ? (
          <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-gray-800 dark:text-foreground">{agent.current.detail}</p>
        ) : null}
        {p ? (
          <div className="mt-2 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/70 dark:bg-black/20">
              {pct !== null ? (
                <div className={cn("h-1.5 rounded-full bg-gradient-to-r transition-all duration-700", a.gradient)} style={{ width: `${pct}%` }} />
              ) : (
                <div className={cn("h-1.5 w-1/3 animate-[agentscan_1.6s_ease-in-out_infinite] rounded-full bg-gradient-to-r", a.gradient)} />
              )}
            </div>
            <span className="text-[10px] tabular-nums text-gray-500">
              {p.total ? `${p.done}/${p.total}` : p.done ? `${p.done} done` : ""}
            </span>
          </div>
        ) : null}
      </div>
    );
  }
  const s = STATUS[agent.status];
  return (
    <div className="rounded-xl border border-dashed border-gray-200 px-3 py-2.5 dark:border-border">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
        <span className={cn("h-2 w-2 rounded-full", s.dot)} />
        <span className={s.text}>{s.label}</span>
        {agent.status === "idle" && nextRun ? (
          <span className="ml-auto inline-flex items-center gap-1 font-normal tabular-nums text-gray-400">
            <Clock className="h-3 w-3" /> next run {countdown(nextRun, now)}
          </span>
        ) : null}
      </div>
      <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-gray-600 dark:text-muted-foreground">
        {agent.note || (agent.status === "idle" ? "Nothing to do right now." : "")}
      </p>
    </div>
  );
}

function Lane({
  agent,
  nextRun,
  now,
  freshEvents,
  wide = false,
}: {
  agent: LiveAgent;
  nextRun: string | null;
  now: number;
  freshEvents: Set<string>;
  wide?: boolean;
}) {
  const a = AGENTS[agent.id];
  const s = STATUS[agent.status];
  const running = Boolean(agent.current);
  return (
    <section
      className={cn(
        "relative flex flex-col gap-3 overflow-hidden rounded-2xl bg-white p-4 shadow-sm ring-1 transition-shadow dark:bg-card",
        s.ring,
        running && "shadow-md",
      )}
    >
      {running ? (
        <span className={cn("pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r", a.gradient)}>
          <span className="absolute inset-y-0 w-1/3 animate-[agentscan_2.4s_ease-in-out_infinite] bg-white/70" />
        </span>
      ) : null}

      <header className="flex items-center gap-2.5">
        <AgentAvatar id={agent.id} size="md" working={running} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-sm font-semibold text-gray-950 dark:text-foreground">{a.name}</p>
          <p className="text-[11px] text-muted-foreground">{a.role}</p>
        </div>
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold", s.text, "bg-gray-50 dark:bg-muted/40")}>
          <span className={cn("h-1.5 w-1.5 rounded-full", s.dot, running && "animate-pulse")} />
          {s.label}
        </span>
      </header>

      <NowBox agent={agent} nextRun={nextRun} now={now} />

      <div className={cn("grid gap-3", wide && "md:grid-cols-3")}>
        {/* Queue */}
        <div>
          <p className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-gray-400">Queue</p>
          <ul className="space-y-1">
            {agent.queue.map((q) => (
              <li key={q.key} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-gray-600 dark:text-muted-foreground">{q.label}</span>
                <span
                  className={cn(
                    "min-w-[22px] rounded-full px-1.5 text-center text-[11px] font-semibold tabular-nums",
                    q.count ? cn(a.tint, a.text) : "bg-gray-50 text-gray-400 dark:bg-muted/40",
                  )}
                >
                  {q.count}
                </span>
              </li>
            ))}
            {agent.capacity ? (
              <li className="pt-1">
                <div className="flex items-center justify-between text-[11px] text-gray-500">
                  <span>Sent today</span>
                  <span className="tabular-nums">
                    {agent.capacity.used} / {agent.capacity.limit}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                  <div
                    className={cn("h-1.5 rounded-full bg-gradient-to-r", a.gradient)}
                    style={{ width: `${agent.capacity.limit ? Math.min(100, (agent.capacity.used / agent.capacity.limit) * 100) : 0}%` }}
                  />
                </div>
              </li>
            ) : null}
          </ul>
        </div>

        {/* Last run */}
        {agent.last_run ? (
          <div>
            <p className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-gray-400">Last run</p>
            <p className="text-xs text-gray-700 dark:text-foreground">
              <span className={cn("font-medium", agent.last_run.status === "failed" && "text-red-600")}>
                {agent.last_run.status === "failed" ? "Failed: " : ""}
                {agent.last_run.result || agent.last_run.label}
              </span>
              <span className="text-gray-400"> · {ago(agent.last_run.finished_at, now)}</span>
            </p>
          </div>
        ) : null}

        {/* Just now */}
        <div className={cn(wide ? "" : "border-t border-gray-100 pt-3 dark:border-border")}>
          <p className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-gray-400">Just now</p>
          {agent.recent.length ? (
            <ul className="space-y-1.5">
              {agent.recent.map((e) => (
                <li
                  key={e.id}
                  className={cn(
                    "rounded-lg px-1.5 py-1 text-xs leading-snug transition-colors duration-1000",
                    freshEvents.has(e.id) ? cn(a.tint, "animate-in fade-in slide-in-from-top-2") : "bg-transparent",
                  )}
                >
                  <span className="text-gray-700 dark:text-foreground">{e.text}</span>
                  <span className="ml-1 text-gray-400">{ago(e.at, now)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-gray-400">Nothing yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}

/** Arrow between two pipeline lanes; a dot travels along it on a fresh handoff. */
function Connector({ active }: { active: boolean }) {
  return (
    <div className="relative hidden w-6 shrink-0 items-center xl:flex" aria-hidden>
      <div className="h-px w-full bg-gray-200 dark:bg-border" />
      <ArrowRight className="absolute -right-1 h-3.5 w-3.5 text-gray-300" />
      {active ? <span className="absolute left-0 h-2 w-2 animate-[handoff_1.2s_ease-in-out_3] rounded-full bg-primary shadow-[0_0_8px_hsl(var(--primary))]" /> : null}
    </div>
  );
}

function LivePage() {
  const workspaceId = useWorkspaceId() as string | undefined;
  const now = useNow();
  const [toggling, setToggling] = useState(false);
  const { data, error, mutate } = useSWR<AgentsLive>(
    workspaceId ? ["outbound-agents-live", workspaceId] : null,
    () => outbound.getAgentsLive(workspaceId as string),
    { refreshInterval: 3000, shouldRetryOnError: true, errorRetryInterval: 5000 },
  );

  const eventIds = useMemo(() => (data?.agents ?? []).flatMap((a) => a.recent.map((e) => e.id)), [data]);
  const freshEvents = useFreshIds(eventIds);
  const handoffIds = useMemo(() => (data?.handoffs ?? []).map((h) => h.id), [data]);
  const freshHandoffs = useFreshIds(handoffIds);

  if (!workspaceId || (!data && !error)) return <SectionLoader />;
  if (!data) {
    return <div className="p-8 text-sm text-muted-foreground">Couldn&apos;t reach the team. Retrying…</div>;
  }

  const byId = Object.fromEntries(data.agents.map((a) => [a.id, a])) as Record<AgentId, LiveAgent>;
  const nextRun = data.scheduler.next_tick_at;
  const activeLink = (from: AgentId, to: AgentId) =>
    data.handoffs.some((h) => h.from === from && h.to === to && freshHandoffs.has(h.id));

  const togglePause = async () => {
    const pausing = !data.paused;
    if (pausing && !window.confirm("Pause the whole team? Every live segment stops until you resume.")) return;
    setToggling(true);
    try {
      const fresh = await outbound.setTeamPaused(workspaceId, pausing);
      await mutate(fresh, false);
      toast.success(pausing ? "Team paused" : "Team resumed");
      (fresh.problems ?? []).slice(0, 3).forEach((msg) => toast(msg, { icon: "⚠️" }));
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
        <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-8">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-sm">
                  <Radio className="h-4 w-4" />
                </span>
                <h1 className="text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">Live</h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Updating every 3s
                </span>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">What each agent is doing right now, what&apos;s waiting for them, and what they just did.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-3 rounded-xl border border-gray-200/80 bg-white px-3 py-2 text-xs shadow-sm dark:border-border dark:bg-card">
                <span className="font-semibold text-gray-950 dark:text-foreground">
                  {data.summary.working} working
                </span>
                {data.summary.waiting_on_you ? (
                  <Link href={workspacePath(workspaceId, "/for-you")} className="font-semibold text-amber-700 hover:underline dark:text-amber-300">
                    {data.summary.waiting_on_you} waiting on you
                  </Link>
                ) : (
                  <span className="text-gray-400">nothing waiting on you</span>
                )}
                {nextRun ? (
                  <span className="inline-flex items-center gap-1 tabular-nums text-gray-500">
                    <Clock className="h-3.5 w-3.5" /> next run {countdown(nextRun, now)}
                  </span>
                ) : null}
              </div>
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
            </div>
          </div>

          {data.paused ? (
            <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
              The team is paused. Nothing is found, written or sent until you resume. Echo still reads replies that come in.
            </div>
          ) : null}

          {/* Atlas oversees the pipeline */}
          <div className="mt-6">
            <Lane agent={byId.atlas} nextRun={nextRun} now={now} freshEvents={freshEvents} wide />
          </div>

          {/* Pipeline: Scout → Quill → Relay → Echo */}
          <div className="mt-4 flex flex-col gap-4 xl:flex-row xl:items-stretch xl:gap-0">
            {PIPELINE.map((id, i) => (
              <div key={id} className="flex min-w-0 flex-1 xl:items-stretch">
                <div className="min-w-0 flex-1">
                  <Lane agent={byId[id]} nextRun={byId[id].next_run_at ?? (id === "echo" ? null : nextRun)} now={now} freshEvents={freshEvents} />
                </div>
                {i < PIPELINE.length - 1 ? <Connector active={activeLink(id, PIPELINE[i + 1])} /> : null}
              </div>
            ))}
          </div>

          {/* Handoffs */}
          <section className="mt-8">
            <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Handoffs</h2>
            <p className="mb-3 text-xs text-muted-foreground">Work passing between agents, and to you.</p>
            {data.handoffs.length ? (
              <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm dark:divide-border dark:border-border dark:bg-card">
                {data.handoffs.map((h) => (
                  <li
                    key={h.id}
                    className={cn(
                      "flex items-center gap-3 px-4 py-2.5 transition-colors duration-1000",
                      freshHandoffs.has(h.id) && "animate-in fade-in slide-in-from-top-2 bg-primary/5",
                    )}
                  >
                    <span className="flex items-center gap-1">
                      <Who id={h.from} size="xs" />
                      <ArrowRight className="h-3 w-3 text-gray-300" />
                      <Who id={h.to} size="xs" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-gray-800 dark:text-foreground">{h.text}</span>
                    <span className="shrink-0 text-[11px] text-gray-400">{ago(h.at, now)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl border border-dashed border-gray-200 py-8 text-center text-sm text-muted-foreground dark:border-border">
                No handoffs yet.
              </p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

LivePage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default LivePage;
