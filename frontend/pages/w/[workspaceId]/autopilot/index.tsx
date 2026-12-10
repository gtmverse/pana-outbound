import { useEffect, useMemo, useState, type MouseEvent, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ChevronRight, Loader2, Pause, Play, Plus, Rocket, Target } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { describeBudget } from "@/components/outbound/outbound-ui";
import { PerformanceBadge } from "@/components/outbound/agent";
import { AgentAvatar, AgentStack } from "@/components/outbound/agents";
import { useHeader } from "@/lib/HeaderContext";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import {
  CAMPAIGN_STATUS_LABEL,
  errorMessage,
  formatCredits,
  listResults,
  outbound,
  type Campaign,
  type CampaignStatus,
} from "@/lib/outbound";

type Filter = "all" | "live" | "paused" | "done";

const FILTERS: { key: Filter; label: string; match: (s: CampaignStatus) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "live", label: "Live", match: (s) => s === "active" },
  { key: "paused", label: "Paused", match: (s) => s === "paused" || s === "draft" },
  { key: "done", label: "Finished", match: (s) => s === "completed" || s === "stopped" },
];

const STATUS_DOT: Record<CampaignStatus, string> = {
  active: "bg-emerald-500",
  paused: "bg-amber-500",
  draft: "bg-gray-300",
  completed: "bg-sky-500",
  stopped: "bg-gray-400",
};

function rate(sent: number, replied: number): number | null {
  return sent > 0 ? (replied / sent) * 100 : null;
}

function SegmentsPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const { setActions, clearHeader } = useHeader();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  const { data, error, isLoading, mutate } = useSWR(
    workspaceId ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId as string),
    { refreshInterval: 30000 },
  );
  const campaigns = useMemo(() => listResults<Campaign>(data), [data]);
  const access = useAccess();
  const canCreate = access.can("segments", "create");
  const canChange = access.can("segments", "edit");

  useEffect(() => {
    if (!workspaceId || !canCreate) return;
    setActions(
      <Button asChild size="sm" className="gap-1.5">
        <Link href={workspacePath(workspaceId, "/autopilot/setup")}>
          <Plus className="h-4 w-4" /> New segment
        </Link>
      </Button>,
    );
    return () => clearHeader();
  }, [workspaceId, canCreate, setActions, clearHeader]);

  const toggle = async (e: MouseEvent, c: Campaign) => {
    e.stopPropagation();
    if (!workspaceId) return;
    setBusyId(c.id);
    try {
      if (c.status === "active") await outbound.pauseCampaign(workspaceId, c.id);
      else if (c.status === "draft") await outbound.launchCampaign(workspaceId, c.id);
      else await outbound.resumeCampaign(workspaceId, c.id);
      await mutate();
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the segment"));
    } finally {
      setBusyId(null);
    }
  };

  if (!workspaceId || isLoading) return <SectionLoader />;

  if (error) {
    return <div className="p-6 text-sm text-gray-500">Couldn&apos;t load segments. Refresh and try again.</div>;
  }

  if (!campaigns.length) {
    return (
      <div className="flex min-h-full flex-col items-center justify-center bg-[#fbfbfc] px-6 py-24 text-center dark:bg-background">
        <AgentStack size="sm" />
        <h2 className="mt-4 text-base font-semibold text-gray-900 dark:text-foreground">No segments yet</h2>
        <p className="mt-1 max-w-md text-sm text-gray-500">
          Give the team your website and Atlas picks who to target. Scout finds the people, Quill writes the emails and
          Relay sends them within your budget.
        </p>
        {canCreate ? (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button asChild className="gap-1.5">
            <Link href={workspacePath(workspaceId, "/home")}>
              <Rocket className="h-4 w-4" /> Brief the team
            </Link>
          </Button>
          <Button asChild variant="outline" className="gap-1.5">
            <Link href={workspacePath(workspaceId, "/autopilot/setup")}>
              <Plus className="h-4 w-4" /> Set up manually
            </Link>
          </Button>
        </div>
        ) : (
          <p className="mt-4 text-xs text-gray-400">An admin or member can start the first segment.</p>
        )}
      </div>
    );
  }

  const totals = campaigns.reduce(
    (t, c) => ({
      found: t.found + (c.stats?.sourced ?? 0),
      sent: t.sent + (c.stats?.sent ?? 0),
      replied: t.replied + (c.stats?.replied ?? 0),
      meetings: t.meetings + (c.stats?.meetings ?? 0),
    }),
    { found: 0, sent: 0, replied: 0, meetings: 0 },
  );
  const live = campaigns.filter((c) => c.status === "active").length;
  const overallRate = rate(totals.sent, totals.replied);
  const current = FILTERS.find((f) => f.key === filter)!;
  const rows = campaigns.filter((c) => current.match(c.status));

  return (
    <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
        {/* Intro */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-sm">
                <Target className="h-4 w-4" />
              </span>
              <h1 className="text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">Segments</h1>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Each segment is a group of buyers the team works on. Scout finds the people, Quill writes, Relay sends, and
              Atlas moves effort toward the segments that reply.
            </p>
          </div>
          <AgentStack ids={["atlas", "scout", "quill", "relay"]} size="sm" />
        </div>

        {/* Summary */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: "Live segments", value: `${live}`, hint: `of ${campaigns.length}` },
            { label: "Prospects found", value: totals.found.toLocaleString() },
            { label: "Emails sent", value: totals.sent.toLocaleString() },
            {
              label: "Replies",
              value: totals.replied.toLocaleString(),
              hint: overallRate !== null ? `${overallRate.toFixed(1)}% reply rate` : undefined,
            },
            { label: "Meetings", value: totals.meetings.toLocaleString() },
          ].map((s) => (
            <div key={s.label} className="rounded-2xl border border-gray-200/80 bg-white px-4 py-3 dark:border-border dark:bg-card">
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{s.label}</p>
              <p className="mt-0.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold tabular-nums tracking-tight text-gray-950 dark:text-foreground">{s.value}</span>
                {s.hint ? <span className="text-xs text-muted-foreground">{s.hint}</span> : null}
              </p>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="mt-8 flex items-center gap-1.5">
          {FILTERS.map((f) => {
            const n = campaigns.filter((c) => f.match(c.status)).length;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                  filter === f.key
                    ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                    : "text-gray-600 hover:bg-white hover:shadow-sm dark:text-muted-foreground dark:hover:bg-card",
                )}
              >
                {f.label}
                <span className={cn("tabular-nums", filter === f.key ? "opacity-70" : "text-gray-400")}>{n}</span>
              </button>
            );
          })}
        </div>

        {/* Table */}
        <div className="mt-3 overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm dark:border-border dark:bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400 dark:border-border">
                  <th className="px-5 py-3 font-medium">Segment</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 text-right font-medium">Found</th>
                  <th className="px-3 py-3 text-right font-medium">Sent</th>
                  <th className="px-3 py-3 font-medium">Replies</th>
                  <th className="px-3 py-3 text-right font-medium">Meetings</th>
                  <th className="px-3 py-3 text-right font-medium">Credits</th>
                  <th className="w-24 px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-border">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-sm text-muted-foreground">
                      No {current.label.toLowerCase()} segments.
                    </td>
                  </tr>
                ) : (
                  rows.map((c) => {
                    const href = workspacePath(workspaceId, `/autopilot/${c.id}`);
                    const sent = c.stats?.sent ?? 0;
                    const replied = c.stats?.replied ?? 0;
                    const r = rate(sent, replied);
                    const busy = busyId === c.id;
                    const canToggle = c.status !== "completed" && c.status !== "stopped";
                    return (
                      <tr
                        key={c.id}
                        onClick={() => router.push(href)}
                        className="group cursor-pointer transition-colors hover:bg-gray-50/70 dark:hover:bg-muted/30"
                      >
                        <td className="px-5 py-4">
                          <Link
                            href={href}
                            onClick={(e) => e.stopPropagation()}
                            className="font-semibold text-gray-950 group-hover:text-primary dark:text-foreground"
                          >
                            {c.name}
                          </Link>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            {typeof c.fit_score === "number" ? (
                              <span className="inline-flex items-center gap-1.5" title="How well this segment fits your offer">
                                <span className="h-1 w-12 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                                  <span
                                    className="block h-1 rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500"
                                    style={{ width: `${c.fit_score}%` }}
                                  />
                                </span>
                                {c.fit_score}% fit
                              </span>
                            ) : null}
                            <span>{describeBudget(c.budget)}</span>
                            {c.auto_created ? (
                              <span className="inline-flex items-center gap-1">
                                <AgentAvatar id="atlas" size="xs" /> Opened by Atlas
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-foreground">
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 rounded-full",
                                  STATUS_DOT[c.status] ?? "bg-gray-300",
                                  c.status === "active" && "animate-pulse",
                                )}
                              />
                              {c.status === "active" ? "Live" : CAMPAIGN_STATUS_LABEL[c.status] ?? c.status}
                            </span>
                            {c.status === "active" && c.performance ? (
                              <PerformanceBadge performance={c.performance} status={c.status} />
                            ) : null}
                          </div>
                          {c.status === "paused" && c.pause_reason ? (
                            <p className="mt-1 max-w-[14rem] truncate text-[11px] text-amber-700" title={c.pause_reason}>
                              {c.pause_reason}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-4 text-right tabular-nums text-gray-700 dark:text-foreground">
                          {(c.stats?.sourced ?? 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-4 text-right tabular-nums text-gray-700 dark:text-foreground">{sent.toLocaleString()}</td>
                        <td className="px-3 py-4">
                          <div className="flex items-center gap-2">
                            <span className="w-5 text-right tabular-nums text-gray-700 dark:text-foreground">{replied}</span>
                            <span className="h-1.5 w-14 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                              <span
                                className="block h-1.5 rounded-full bg-emerald-500"
                                style={{ width: `${Math.min(100, (r ?? 0) * 5)}%` }}
                              />
                            </span>
                            <span className="text-[11px] tabular-nums text-muted-foreground">
                              {r !== null ? `${r.toFixed(1)}%` : "—"}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-4 text-right tabular-nums text-gray-700 dark:text-foreground">
                          {c.stats?.meetings ?? 0}
                        </td>
                        <td className="px-3 py-4 text-right tabular-nums text-muted-foreground">
                          {formatCredits(c.stats?.credits_spent)}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center justify-end gap-1">
                            {canToggle && canChange ? (
                              <button
                                type="button"
                                onClick={(e) => void toggle(e, c)}
                                disabled={busy}
                                title={c.status === "active" ? "Pause" : c.status === "draft" ? "Launch" : "Resume"}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-white hover:text-gray-900 hover:shadow-sm disabled:opacity-50 dark:hover:bg-card"
                              >
                                {busy ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : c.status === "active" ? (
                                  <Pause className="h-4 w-4" />
                                ) : (
                                  <Play className="h-4 w-4" />
                                )}
                              </button>
                            ) : null}
                            <ChevronRight className="h-4 w-4 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-500" />
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

SegmentsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default SegmentsPage;
