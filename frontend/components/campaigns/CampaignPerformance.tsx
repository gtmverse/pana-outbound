// @ts-nocheck
import useSWR from "swr";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Pause,
  Rocket,
  Send,
  UserMinus,
  Users,
  XCircle,
} from "lucide-react";

import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";

const STEP_TITLES = {
  send_email: "Email",
  email: "Email",
  check_connection: "Check connection",
  connection_request: "Invitation",
  invite: "Invitation",
  direct_message: "Chat message",
  message: "Chat message",
  inmail: "InMail",
};

const IN_PROGRESS = ["pending", "queued", "active", "running", "waiting", "connected", "connection_sent", "message_sent"];

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

function StatCard({ icon: Icon, tone, value, label, sub }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-card">
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", tone)}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span className="text-xl font-semibold tabular-nums text-foreground">{value}</span>
          {sub != null && <span className="text-xs tabular-nums text-muted-foreground">{sub}</span>}
        </div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{children}</div>
    </section>
  );
}

/** Campaign results: lead funnel, grouped stats and a per-step breakdown. */
export function CampaignPerformance({ workspaceId, sequenceId, children }) {
  const base = workspaceId && sequenceId ? `/v1/${workspaceId}/linkedin-sequences/${sequenceId}` : null;
  const fetcher = (url) => apiClient.get(url);
  const { data: analytics, isLoading } = useSWR(base ? `${base}/analytics/` : null, fetcher, { refreshInterval: 60000 });
  const { data: history } = useSWR(base ? `${base}/history/` : null, fetcher, { refreshInterval: 60000 });

  if (isLoading || !analytics) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const leads = history?.history || [];
  const total = analytics.total_enrolled || 0;
  const contacted = leads.filter((l) => (l.logs || []).some((log) => log.status === "sent")).length;
  const inProgress = leads.filter((l) => IN_PROGRESS.includes(l.status)).length;
  const steps = analytics.steps || [];
  const sent = steps.reduce((n, s) => n + (s.sent_count || 0), 0);
  const failed = steps.reduce((n, s) => n + (s.failed_count || 0), 0);

  const funnel = [
    { label: "In campaign", value: total },
    { label: "Contacted", value: contacted },
    { label: "Replied", value: analytics.replied_count || 0 },
    { label: "Finished", value: analytics.completed_count || 0 },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-card">
        <h3 className="text-sm font-semibold text-foreground">Lead funnel</h3>
        <p className="text-xs text-muted-foreground">Share of leads in the campaign that reached each stage.</p>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {funnel.map((stage, i) => {
            const share = i === 0 ? (total > 0 ? 100 : 0) : pct(stage.value, total);
            return (
              <div key={stage.label}>
                <div className="text-xs text-muted-foreground">{stage.label}</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold tabular-nums text-foreground">{stage.value}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{share}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className="h-full rounded-full bg-orange-500" style={{ width: `${share}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Section title="Leads">
        <StatCard icon={Users} tone="bg-slate-100 text-slate-600 dark:bg-slate-800" value={total} label="Leads in campaign" />
        <StatCard
          icon={Rocket}
          tone="bg-orange-50 text-orange-600 dark:bg-orange-950/50"
          value={inProgress}
          sub={`${pct(inProgress, total)}%`}
          label="In progress"
        />
        <StatCard
          icon={CheckCircle2}
          tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50"
          value={analytics.completed_count || 0}
          sub={`${analytics.completion_rate || 0}%`}
          label="Finished the sequence"
        />
      </Section>

      <Section title="Delivery">
        <StatCard icon={Send} tone="bg-blue-50 text-blue-600 dark:bg-blue-950/50" value={sent} label="Messages sent" />
        <StatCard icon={XCircle} tone="bg-rose-50 text-rose-600 dark:bg-rose-950/50" value={failed} label="Messages not sent" />
        <StatCard
          icon={CheckCircle2}
          tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50"
          value={`${pct(sent, sent + failed)}%`}
          label="Delivery rate"
        />
      </Section>

      <Section title="Signals">
        <StatCard
          icon={MessageSquare}
          tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50"
          value={`${analytics.reply_rate || 0}%`}
          sub={analytics.replied_count || 0}
          label="Reply rate"
        />
        <StatCard
          icon={UserMinus}
          tone="bg-slate-100 text-slate-600 dark:bg-slate-800"
          value={analytics.unsubscribed_count || 0}
          label="Unsubscribed"
        />
        <StatCard
          icon={analytics.failed_count ? AlertCircle : Pause}
          tone="bg-amber-50 text-amber-600 dark:bg-amber-950/50"
          value={(analytics.failed_count || 0) + (analytics.paused_count || 0)}
          sub={`${analytics.failed_count || 0} failed · ${analytics.paused_count || 0} paused`}
          label="Need attention"
        />
      </Section>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-card">
        <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-foreground">Step details</h3>
        </div>
        {steps.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-muted-foreground">No steps saved yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400">
                <th className="px-5 py-2 font-medium">Step</th>
                <th className="px-3 py-2 text-right font-medium">Sent</th>
                <th className="px-3 py-2 text-right font-medium">Not sent</th>
                <th className="px-3 py-2 text-right font-medium">Replies</th>
                <th className="px-5 py-2 text-right font-medium">Reply rate</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((s) => (
                <tr key={s.step_id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="px-5 py-2.5 text-foreground">
                    <span className="text-slate-400">{s.step_order}.</span>{" "}
                    {STEP_TITLES[s.action_type] || s.condition_type || s.step_type || "Step"}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{s.sent_count}</td>
                  <td className={cn("px-3 py-2.5 text-right tabular-nums", s.failed_count ? "text-rose-600" : "")}>{s.failed_count}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{s.replied_count}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{s.reply_rate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {children}
    </div>
  );
}
