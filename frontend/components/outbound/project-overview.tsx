"use client";

/**
 * One project in full: what the team is doing for it right now, every step it
 * has finished (with counts), and how it performs (totals, the last two
 * weeks, each segment).
 */

import type { ReactNode } from "react";
import useSWR from "swr";
import { Building2, Check, Globe, Loader2, Mail, MessageSquareReply, Send, Target, Users, CalendarCheck } from "lucide-react";
import { AgentAvatar, AGENTS } from "@/components/outbound/agents";
import { timeAgo } from "@/components/outbound/agent";
import { cn } from "@/lib/utils";
import { outbound, type ProjectOverview as Overview, type ProjectRun } from "@/lib/outbound";
import { RUN_LABEL, runState } from "@/lib/segmentRun";

const card = "rounded-[22px] border border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-card";
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "–");
const num = (n: number) => n.toLocaleString();

export type FlowStep = "research" | "segments" | "companies" | "people" | "emails" | "send";

/** Which agent's running work moves which step. */
const STEP_AGENT: Record<FlowStep, ProjectRun["agent"]> = {
  research: "atlas",
  segments: "atlas",
  companies: "scout",
  people: "scout",
  emails: "quill",
  send: "relay",
};

function Heading({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-[15px] font-semibold text-gray-950 dark:text-foreground">{title}</h2>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

function RunRow({ run }: { run: ProjectRun }) {
  const share = run.total ? Math.min(100, Math.round((run.done / run.total) * 100)) : null;
  return (
    <li className="flex items-start gap-3 py-2.5">
      <AgentAvatar id={run.agent} size="sm" working={run.status === "running"} />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-gray-900 dark:text-foreground">
          <span className="font-semibold">{AGENTS[run.agent].name}</span> · {run.label}
          {run.segment ? <span className="text-muted-foreground"> for {run.segment}</span> : null}
        </p>
        {run.status === "running" ? (
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
              <div
                className={cn("h-full rounded-full bg-emerald-500 transition-all", share === null && "w-1/3 animate-pulse")}
                style={share === null ? undefined : { width: `${Math.max(4, share)}%` }}
              />
            </div>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {run.total ? `${run.done}/${run.total}` : "working"}
            </span>
          </div>
        ) : (
          <p className={cn("mt-0.5 text-[12px]", run.status === "failed" ? "text-red-600" : "text-muted-foreground")}>
            {run.result || run.detail || (run.status === "failed" ? "Didn't finish" : "Done")} · {timeAgo(run.finished_at || run.started_at)}
          </p>
        )}
      </div>
    </li>
  );
}

export function ProjectOverview({
  workspaceId,
  site,
  companyName,
  onOpenStep,
}: {
  workspaceId: string;
  site: string;
  companyName?: string;
  /** Open a step in the editable workspace. */
  onOpenStep?: (step: FlowStep) => void;
}) {
  const { data, error, isLoading, mutate } = useSWR<Overview>(["outbound-project-overview", workspaceId, site], () => outbound.getProjectOverview(workspaceId, site), {
    refreshInterval: (latest) => (latest?.running.length ? 5000 : 20000),
  });

  if (!data && error && !isLoading) {
    return (
      <div className={cn(card, "flex flex-col items-center justify-center gap-2 py-14 text-center")}>
        <p className="text-sm font-medium text-gray-900 dark:text-foreground">Couldn&apos;t load this project&apos;s overview.</p>
        <p className="text-xs text-muted-foreground">The server may be restarting. The Steps tab still works.</p>
        <button type="button" onClick={() => void mutate()} className="mt-1 rounded-full border border-gray-200 px-3 py-1.5 text-xs font-medium hover:bg-gray-50 dark:border-border">
          Try again
        </button>
      </div>
    );
  }
  if (isLoading || !data) {
    return (
      <div className={cn(card, "flex items-center justify-center py-16")}>
        <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
      </div>
    );
  }

  const t = data.totals;
  const busy = new Set(data.running.map((r) => r.agent));
  const steps: { key: FlowStep; label: string; icon: ReactNode; value: string; done: boolean }[] = [
    { key: "research", label: "Research", icon: <Globe className="h-4 w-4" />, value: companyName || site, done: true },
    { key: "segments", label: "Segments", icon: <Target className="h-4 w-4" />, value: num(t.segments), done: t.segments > 0 },
    { key: "companies", label: "Companies", icon: <Building2 className="h-4 w-4" />, value: num(t.companies), done: t.companies > 0 },
    { key: "people", label: "Decision makers", icon: <Users className="h-4 w-4" />, value: num(t.found), done: t.found > 0 },
    { key: "emails", label: "Emails written", icon: <Mail className="h-4 w-4" />, value: num(t.written), done: t.written > 0 },
    { key: "send", label: "Sent", icon: <Send className="h-4 w-4" />, value: num(t.sent), done: t.sent > 0 },
  ];
  const kpis: { label: string; value: string; hint?: string; tone?: string }[] = [
    { label: "Sent", value: num(t.sent), hint: t.sent ? `${num(t.written)} written` : "Nothing sent yet" },
    { label: "Opened", value: pct(t.opened, t.sent), hint: `${num(t.opened)} opens` },
    { label: "Replied", value: pct(t.replied, t.sent), hint: `${num(t.replied)} replies`, tone: "text-violet-700 dark:text-violet-300" },
    { label: "Interested", value: num(t.positive), hint: pct(t.positive, t.replied) + " of replies", tone: "text-emerald-700 dark:text-emerald-300" },
    { label: "Meetings", value: num(t.meetings), tone: "text-emerald-700 dark:text-emerald-300" },
    { label: "Bounced", value: pct(t.bounced, t.sent), hint: `${num(t.unsubscribed)} unsubscribed` },
    { label: "Credits spent", value: Number(t.credits_spent || 0).toLocaleString(undefined, { maximumFractionDigits: 1 }) },
  ];
  const peak = Math.max(1, ...data.daily.map((d) => Math.max(d.found, d.sent, d.replies)));

  return (
    <div className="space-y-6">
      {/* Every step, with what it made */}
      <section>
        <Heading title="Progress" hint="Every step for this project. Click one to open and change it." />
        <ol className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {steps.map((s, i) => {
            const working = busy.has(STEP_AGENT[s.key]) && s.key !== "research";
            return (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => onOpenStep?.(s.key)}
                  className={cn(card, "group flex h-full w-full flex-col gap-2 p-4 text-left transition hover:border-gray-300 hover:shadow-sm")}
                >
                  <span className="flex items-center justify-between">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gray-50 text-gray-600 dark:bg-muted dark:text-foreground">{s.icon}</span>
                    {working ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                        <Loader2 className="h-3 w-3 animate-spin" /> Running
                      </span>
                    ) : s.done ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                        <Check className="h-3 w-3" strokeWidth={3} /> Done
                      </span>
                    ) : (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500 dark:bg-muted">Step {i + 1}</span>
                    )}
                  </span>
                  <span className="truncate text-lg font-semibold tabular-nums text-gray-950 dark:text-foreground">{s.value}</span>
                  <span className="text-[12px] text-muted-foreground group-hover:text-gray-900 dark:group-hover:text-foreground">{s.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Running now + recently finished | activity */}
      <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className={cn(card, "p-5")}>
          <Heading
            title="Running now"
            hint={data.running.length ? `${data.running.length} job${data.running.length === 1 ? "" : "s"} in progress` : "Nothing in progress. The team checks for new work on its own."}
          />
          {data.running.length ? (
            <ul className="divide-y divide-gray-100 dark:divide-border">{data.running.map((r) => <RunRow key={r.id} run={r} />)}</ul>
          ) : (
            <p className="rounded-2xl bg-gray-50 px-4 py-3 text-[13px] text-muted-foreground dark:bg-muted/40">Everyone is between runs for this project.</p>
          )}
          <div className="mt-5 border-t border-gray-100 pt-4 dark:border-border">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">Completed</p>
            {data.finished.length ? (
              <ul className="divide-y divide-gray-100 dark:divide-border">{data.finished.map((r) => <RunRow key={r.id} run={r} />)}</ul>
            ) : (
              <p className="text-[13px] text-muted-foreground">Nothing finished yet.</p>
            )}
          </div>
        </div>

        <div className={cn(card, "p-5")}>
          <Heading title="Activity" hint="What the team did for this project." />
          {data.activity.length ? (
            <ol className="max-h-[520px] space-y-3 overflow-y-auto pr-1">
              {data.activity.map((e) => (
                <li key={e.id} className="flex gap-2.5">
                  <AgentAvatar id={e.agent} size="xs" className="mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-[13px] leading-snug text-gray-800 dark:text-foreground">{e.text}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {AGENTS[e.agent]?.name}{e.segment ? ` · ${e.segment}` : ""} · {timeAgo(e.at)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[13px] text-muted-foreground">No activity yet.</p>
          )}
        </div>
      </section>

      {/* Analytics */}
      <section>
        <Heading title="Analytics" hint="How this project performs across all its segments." />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
          {kpis.map((k) => (
            <div key={k.label} className={cn(card, "px-4 py-3")}>
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{k.label}</p>
              <p className={cn("mt-0.5 text-xl font-semibold tabular-nums text-gray-950 dark:text-foreground", k.tone)}>{k.value}</p>
              {k.hint ? <p className="truncate text-[11px] text-muted-foreground">{k.hint}</p> : null}
            </div>
          ))}
        </div>

        <div className={cn(card, "mt-4 p-5")}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-gray-950 dark:text-foreground">Last 14 days</p>
            <div className="flex gap-3 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-sky-400" /> People found</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-500" /> Sent</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-violet-500" /> Replies</span>
            </div>
          </div>
          <div className="flex h-40 items-end gap-1.5">
            {data.daily.map((d) => (
              <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
                <div className="flex h-full items-end justify-center gap-[2px]">
                  {([["found", "bg-sky-400"], ["sent", "bg-emerald-500"], ["replies", "bg-violet-500"]] as const).map(([k, c]) => (
                    <div key={k} className={cn("w-full max-w-[10px] rounded-t-sm", c, !d[k] && "opacity-0")} style={{ height: `${Math.max(d[k] ? 3 : 0, (d[k] / peak) * 100)}%` }} />
                  ))}
                </div>
                <span className="pointer-events-none absolute -top-8 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-gray-950 px-2 py-1 text-[10px] text-white group-hover:block">
                  {new Date(d.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}: {d.found} found · {d.sent} sent · {d.replies} replies
                </span>
                <span className="mt-1 text-center text-[9px] tabular-nums text-gray-400">{new Date(d.date).getDate()}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={cn(card, "mt-4 overflow-x-auto")}>
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-b border-gray-100 text-left text-[11px] uppercase tracking-[0.06em] text-gray-400 dark:border-border">
                <th className="px-5 py-3 font-medium">Segment</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 text-right font-medium">Found</th>
                <th className="px-3 py-3 text-right font-medium">Written</th>
                <th className="px-3 py-3 text-right font-medium">Sent</th>
                <th className="px-3 py-3 text-right font-medium">Opened</th>
                <th className="px-3 py-3 text-right font-medium">Replied</th>
                <th className="px-3 py-3 text-right font-medium">Interested</th>
                <th className="px-3 py-3 text-right font-medium">Meetings</th>
                <th className="px-5 py-3 text-right font-medium">Credits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-border">
              {data.segments.map((s) => {
                const state = runState(s);
                return (
                  <tr key={s.id} className="hover:bg-gray-50/60 dark:hover:bg-muted/30">
                    <td className="max-w-[260px] truncate px-5 py-3 font-medium text-gray-950 dark:text-foreground">{s.name}</td>
                    <td className="px-3 py-3">
                      <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[12px]",
                        state === "sending" ? "text-emerald-700" : state === "finding" ? "text-sky-700" : state === "paused" ? "text-amber-700" : "text-gray-500")}>
                        <span className={cn("h-1.5 w-1.5 rounded-full",
                          state === "sending" ? "bg-emerald-500" : state === "finding" ? "bg-sky-500" : state === "paused" ? "bg-amber-500" : "bg-gray-300")} />
                        {s.status === "completed" ? "Finished" : RUN_LABEL[state]}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{num(s.found)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{num(s.written)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{num(s.sent)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{pct(s.opened, s.sent)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{num(s.replied)} <span className="text-gray-400">({pct(s.replied, s.sent)})</span></td>
                    <td className="px-3 py-3 text-right tabular-nums">{num(s.positive)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{num(s.meetings)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{Number(s.credits_spent || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <p className="flex items-center justify-center gap-1.5 text-[11px] text-gray-400">
        <MessageSquareReply className="h-3 w-3" /> Replies are answered by Echo · <CalendarCheck className="h-3 w-3" /> meetings show here as they're booked
      </p>
    </div>
  );
}
