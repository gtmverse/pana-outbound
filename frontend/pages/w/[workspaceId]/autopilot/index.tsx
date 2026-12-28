import { useEffect, useMemo, useState, type MouseEvent, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ChevronDown, ChevronRight, Globe, Loader2, Pause, PenLine, Play, Plus, Trash2 } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { describeBudget } from "@/components/outbound/outbound-ui";
import { PerformanceBadge } from "@/components/outbound/agent";
import { AgentAvatar } from "@/components/outbound/agents";
import { CampaignStartHero, type StartSubmit } from "@/components/outbound/campaign-start-hero";
import { useHeader } from "@/lib/HeaderContext";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { groupSegmentsByWebsite, MANUAL_GROUP_KEY } from "@/lib/segmentGroups";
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

const COLLAPSED_KEY = "segments:collapsed-groups";

/** "Paused by user." is the backend's note for a manual pause: say it plainly. */
function pauseNote(reason: string): { text: string; byYou: boolean } {
  const m = reason.match(/^paused by (the )?(user|you)\.?(?::\s*(.*))?$/i);
  if (m) return { text: m[3] ? `Paused by you: ${m[3]}` : "Paused by you", byYou: true };
  return { text: reason, byYou: false };
}

function sumStats(list: Campaign[]) {
  return list.reduce(
    (t, c) => ({
      found: t.found + (c.stats?.sourced ?? 0),
      sent: t.sent + (c.stats?.sent ?? 0),
      replied: t.replied + (c.stats?.replied ?? 0),
      meetings: t.meetings + (c.stats?.meetings ?? 0),
      credits: t.credits + (Number(c.stats?.credits_spent) || 0),
    }),
    { found: 0, sent: 0, replied: 0, meetings: 0, credits: 0 },
  );
}

function SegmentsPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const { setActions, clearHeader } = useHeader();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [startText, setStartText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<Campaign | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "[]");
      if (Array.isArray(saved)) setCollapsed(new Set(saved.filter((k) => typeof k === "string")));
    } catch {
      /* ignore a bad saved value */
    }
  }, []);

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        /* storage may be unavailable */
      }
      return next;
    });
  };

  const { data, error, isLoading, mutate } = useSWR(
    workspaceId ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId as string),
    { refreshInterval: 30000 },
  );
  const campaigns = useMemo(() => listResults<Campaign>(data), [data]);
  const access = useAccess();
  const canCreate = access.can("segments", "create");
  const canChange = access.can("segments", "edit");
  const canRemove = access.can("segments", "delete");

  useEffect(() => {
    if (!workspaceId || !canCreate) return;
    setActions(
      <Button asChild size="sm" className="gap-1.5 rounded-full px-4">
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
    // A draft may still need a mailbox: finish it on its own screen.
    if (c.status === "draft") {
      void router.push(workspacePath(workspaceId, `/autopilot/${c.id}`));
      return;
    }
    setBusyId(c.id);
    try {
      if (c.status === "active") await outbound.pauseCampaign(workspaceId, c.id);
      else await outbound.resumeCampaign(workspaceId, c.id);
      await mutate();
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the segment"));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async () => {
    const c = toDelete;
    if (!workspaceId || !c) return;
    try {
      // The server refuses to delete a live segment, so stop it first.
      if (c.status === "active") await outbound.pauseCampaign(workspaceId, c.id);
      await outbound.deleteCampaign(workspaceId, c.id);
      toast.success(`Deleted "${c.name}"`);
    } catch (err) {
      toast.error(errorMessage(err, "Could not delete the segment"));
    } finally {
      await mutate();
    }
  };

  if (!workspaceId || isLoading) return <SectionLoader />;

  if (error) {
    return <div className="p-6 text-sm text-gray-500">Couldn&apos;t load segments. Refresh and try again.</div>;
  }

  if (!campaigns.length) {
    const setup = (query?: Record<string, string>) =>
      void router.push({ pathname: workspacePath(workspaceId, "/autopilot/setup"), query });
    return (
      <div className="min-h-[calc(100vh-3.5rem)] bg-gray-50 px-6 py-8 dark:bg-background">
        <div className="mx-auto max-w-5xl">
          {canCreate ? (
            <CampaignStartHero
              value={startText}
              onChange={setStartText}
              onSubmit={(start: StartSubmit) => {
                if (start.intent === "event") setup(start.url ? { source: "event", url: start.url } : { source: "event" });
                else if (start.intent === "website") setup({ intent: "website", q: start.url });
                else setup({ q: start.text });
              }}
              links={
                <>
                  <Link href={workspacePath(workspaceId, "/autopilot/setup")}>Set up step by step</Link>
                  <Link href={workspacePath(workspaceId, "/leads?import=1")}>Upload a list (CSV)</Link>
                </>
              }
            />
          ) : (
            <div className="mx-auto mt-24 max-w-md text-center">
              <h2 className="text-xl font-semibold text-gray-950 dark:text-foreground">No segments yet</h2>
              <p className="mt-2 text-sm text-gray-500">An admin or member can start the first segment.</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const totals = sumStats(campaigns);
  const live = campaigns.filter((c) => c.status === "active").length;
  const overallRate = rate(totals.sent, totals.replied);
  const current = FILTERS.find((f) => f.key === filter)!;
  const rows = campaigns.filter((c) => current.match(c.status));
  const groups = groupSegmentsByWebsite(rows);

  const renderRow = (c: Campaign) => {
    const href = workspacePath(workspaceId, `/autopilot/${c.id}`);
    const sent = c.stats?.sent ?? 0;
    const replied = c.stats?.replied ?? 0;
    const r = rate(sent, replied);
    const busy = busyId === c.id;
    const canToggle = c.status !== "completed" && c.status !== "stopped";
    const note = c.status === "paused" && c.pause_reason ? pauseNote(c.pause_reason) : null;
    return (
      <tr
        key={c.id}
        onClick={() => router.push(href)}
        className="group cursor-pointer transition-colors hover:bg-[#f6f7f5] dark:hover:bg-white/[0.03]"
      >
        <td className="py-4 pl-12 pr-5">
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
                  <span className="block h-1 rounded-full bg-primary" style={{ width: `${c.fit_score}%` }} />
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
          {note ? (
            <p
              className={cn(
                "mt-1 max-w-[14rem] truncate text-[11px]",
                note.byYou ? "text-muted-foreground" : "text-amber-700",
              )}
              title={note.text}
            >
              {note.text}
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
                className="block h-1.5 rounded-full bg-gradient-to-r from-[#3f8f43] to-[#8fcf4f]"
                style={{ width: `${Math.min(100, (r ?? 0) * 5)}%` }}
              />
            </span>
            <span className="w-9 text-[11px] tabular-nums text-muted-foreground">{r !== null ? `${r.toFixed(1)}%` : "—"}</span>
          </div>
        </td>
        <td className="px-3 py-4 text-right tabular-nums text-gray-700 dark:text-foreground">{c.stats?.meetings ?? 0}</td>
        <td className="px-3 py-4 text-right tabular-nums text-muted-foreground">{formatCredits(c.stats?.credits_spent)}</td>
        <td className="px-5 py-4">
          <div className="flex items-center justify-end gap-1">
            {canToggle && canChange ? (
              <button
                type="button"
                onClick={(e) => void toggle(e, c)}
                disabled={busy}
                title={c.status === "active" ? "Pause" : c.status === "draft" ? "Finish setting up" : "Resume"}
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
            {canRemove ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setToDelete(c);
                }}
                disabled={busy}
                title="Delete"
                aria-label={`Delete ${c.name}`}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-white hover:text-red-600 hover:shadow-sm disabled:opacity-50 dark:hover:bg-card"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
            <ChevronRight className="h-4 w-4 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-500" />
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="min-h-full bg-[#f6f7f5] dark:bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
        {/* Intro */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground sm:text-[28px]">Segments</h1>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Each segment is a group of buyers the team works on. Scout finds the people, Quill writes, Relay sends, and
              Atlas moves effort toward the segments that reply.
            </p>
          </div>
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
            <div key={s.label} className="rounded-[20px] border border-black/[0.06] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(16,24,16,0.04)] dark:border-white/[0.08] dark:bg-card">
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
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                  filter === f.key
                    ? "bg-white text-gray-950 shadow-[0_1px_2px_rgba(16,24,16,0.05),0_6px_16px_-10px_rgba(16,24,16,0.25)] dark:bg-white/[0.1] dark:text-white"
                    : "text-gray-500 hover:bg-white/70 hover:text-gray-900 dark:text-muted-foreground dark:hover:bg-white/[0.06]",
                )}
              >
                {f.label}
                <span className={cn("tabular-nums", filter === f.key ? "opacity-70" : "text-gray-400")}>{n}</span>
              </button>
            );
          })}
        </div>

        {/* Table */}
        <div className="mt-3 overflow-hidden rounded-[24px] border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,16,0.04),0_18px_40px_-28px_rgba(16,24,16,0.25)] dark:border-white/[0.08] dark:bg-card">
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
              {rows.length === 0 ? (
                <tbody>
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-sm text-muted-foreground">
                      No {current.label.toLowerCase()} segments.
                    </td>
                  </tr>
                </tbody>
              ) : (
                groups.map((g) => {
                  const open = !collapsed.has(g.key);
                  const t = sumStats(g.segments);
                  const gr = rate(t.sent, t.replied);
                  const liveHere = g.segments.filter((c) => c.status === "active").length;
                  const manual = g.key === MANUAL_GROUP_KEY;
                  return (
                    <tbody key={g.key} className="divide-y divide-gray-100 border-b border-gray-100 last:border-b-0 dark:divide-border dark:border-border">
                      <tr
                        onClick={() => toggleGroup(g.key)}
                        aria-expanded={open}
                        className="cursor-pointer bg-[#fafaf8] text-[13px] transition-colors hover:bg-[#f3f4f1] dark:bg-white/[0.02] dark:hover:bg-white/[0.04]"
                      >
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2.5">
                            <ChevronDown
                              className={cn("h-4 w-4 shrink-0 text-gray-400 transition-transform", !open && "-rotate-90")}
                            />
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-black/[0.06] bg-white text-gray-500 dark:border-white/10 dark:bg-white/[0.04]">
                              {manual ? <PenLine className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                            </span>
                            <span className="font-semibold text-gray-950 dark:text-foreground">{g.label}</span>
                            <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[11px] font-medium tabular-nums text-gray-500 dark:bg-white/[0.08]">
                              {g.segments.length} {g.segments.length === 1 ? "segment" : "segments"}
                            </span>
                            {!manual ? (
                              <a
                                href={`https://${g.label}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-[11px] text-gray-400 underline-offset-2 hover:text-gray-700 hover:underline"
                              >
                                Visit
                              </a>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">
                          {liveHere > 0 ? (
                            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> {liveHere} live
                            </span>
                          ) : (
                            "None live"
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums text-gray-900 dark:text-foreground">
                          {t.found.toLocaleString()}
                        </td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums text-gray-900 dark:text-foreground">
                          {t.sent.toLocaleString()}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <span className="w-5 text-right font-medium tabular-nums text-gray-900 dark:text-foreground">{t.replied}</span>
                            <span className="w-14" />
                            <span className="w-9 text-[11px] tabular-nums text-muted-foreground">
                              {gr !== null ? `${gr.toFixed(1)}%` : "—"}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums text-gray-900 dark:text-foreground">{t.meetings}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">{formatCredits(t.credits)}</td>
                        <td className="px-5 py-3" />
                      </tr>
                      {open ? g.segments.map(renderRow) : null}
                    </tbody>
                  );
                })
              )}
            </table>
          </div>
        </div>
      </div>
      <DeleteDialog
        open={!!toDelete}
        onOpenChange={(open) => {
          if (!open) setToDelete(null);
        }}
        onConfirm={remove}
        title={toDelete ? `Delete "${toDelete.name}"?` : "Delete segment?"}
        description={
          (toDelete?.status === "active" ? "This segment is live. It will be paused, then deleted. " : "") +
          "Its sequence and schedule go away for good, and no more emails are sent from it. The people it found stay in your leads. This can't be undone."
        }
        confirmText="Delete segment"
      />
    </div>
  );
}

SegmentsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default SegmentsPage;
