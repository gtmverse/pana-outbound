"use client";

/**
 * Live: which project (website) is running right now, each with its own
 * Pause / Run and a way into its workspace.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ArrowRight, Loader2, Pause, PenLine, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { errorMessage, listResults, outbound, type Campaign } from "@/lib/outbound";
import { MANUAL_GROUP_KEY, groupSegmentsByWebsite } from "@/lib/segmentGroups";
import { groupRun, setSegmentsRunning } from "@/lib/segmentRun";

const TONE = {
  sending: { chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300", dot: "animate-pulse bg-emerald-500" },
  finding: { chip: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300", dot: "animate-pulse bg-sky-500" },
  paused: { chip: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300", dot: "bg-amber-500" },
  idle: { chip: "bg-gray-100 text-gray-600 dark:bg-muted dark:text-muted-foreground", dot: "bg-gray-300" },
};

export function LiveProjects({ workspaceId, canPause, onChanged }: { workspaceId: string; canPause: boolean; onChanged?: () => unknown }) {
  // Same key as the sidebar and the Project page, so a pause shows everywhere.
  const { data, mutate } = useSWR(["outbound-campaigns", workspaceId], () => outbound.listCampaigns(workspaceId), {
    refreshInterval: 15000,
  });
  const all = useMemo(() => listResults<Campaign>(data).filter((c) => c.status !== "stopped"), [data]);
  const groups = useMemo(() => groupSegmentsByWebsite(all), [all]);
  const { data: icons } = useSWR(groups.length ? ["live-site-icons", workspaceId] : null, () => outbound.siteIcons(workspaceId), {
    revalidateOnFocus: false,
    dedupingInterval: 3600_000,
  });
  const [busy, setBusy] = useState<string | null>(null);

  if (!groups.length) return null;

  const toggle = async (key: string, ids: string[], run: boolean, label: string) => {
    setBusy(key);
    try {
      const { ok, failed } = await setSegmentsRunning(workspaceId, ids, run, key);
      if (ok) toast.success(`${label} ${run ? "is running" : "is paused"}`);
      if (failed.length) toast.error(errorMessage(failed[0], `Couldn't ${run ? "run" : "pause"} ${failed.length} segment${failed.length === 1 ? "" : "s"}.`));
      await Promise.all([mutate(), onChanged?.()]);
    } finally {
      setBusy(null);
    }
  };

  const running = groups.filter((g) => groupRun(g.segments).working.length).length;

  return (
    <section className="mt-6 rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">Projects</h2>
          <p className="text-xs text-muted-foreground">
            {running ? `${running} of ${groups.length} running. ` : "None running. "}Pause or run each one on its own.
          </p>
        </div>
      </div>
      <ul className="divide-y divide-gray-100 dark:divide-border">
        {groups.map((g) => {
          const gr = groupRun(g.segments);
          const state = gr.sending ? "sending" : gr.finding ? "finding" : gr.paused.length ? "paused" : "idle";
          const label =
            state === "sending"
              ? `Sending · ${gr.sending} of ${g.segments.length}`
              : state === "finding"
                ? `Finding people · no mailbox yet`
                : state === "paused"
                  ? "Paused"
                  : "Not started";
          const found = g.segments.reduce((n, c) => n + (c.stats?.sourced ?? 0), 0);
          const sent = g.segments.reduce((n, c) => n + (c.stats?.sent ?? 0), 0);
          const replied = g.segments.reduce((n, c) => n + (c.stats?.replied ?? 0), 0);
          const manual = g.key === MANUAL_GROUP_KEY;
          const icon = manual ? "" : icons?.icons?.[g.key];
          const href = workspacePath(workspaceId, `/project?site=${encodeURIComponent(g.key)}`);
          return (
            <li key={g.key} className="flex flex-wrap items-center gap-3 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-100 bg-white dark:border-border dark:bg-background">
                {manual ? (
                  <PenLine className="h-3.5 w-3.5 text-gray-500" />
                ) : icon ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={icon} alt="" className="h-5 w-5 object-contain" referrerPolicy="no-referrer" />
                ) : (
                  <span className="text-[11px] font-bold uppercase text-gray-500">{g.label.charAt(0)}</span>
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <Link href={href} className="truncate text-sm font-semibold text-gray-950 hover:underline dark:text-foreground">{g.label}</Link>
                  <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium", TONE[state].chip)}>
                    <span className={cn("h-1.5 w-1.5 rounded-full", TONE[state].dot)} />
                    {label}
                  </span>
                </p>
                <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                  {g.segments.length} segment{g.segments.length === 1 ? "" : "s"} · {found.toLocaleString()} found · {sent.toLocaleString()} sent · {replied.toLocaleString()} replied
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {canPause && gr.action ? (
                  <button
                    type="button"
                    disabled={busy === g.key}
                    onClick={() => void toggle(g.key, gr.ids, gr.action === "run", g.label)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium disabled:opacity-60",
                      gr.action === "pause"
                        ? "border border-gray-200 bg-white text-gray-800 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground"
                        : "bg-emerald-600 text-white hover:bg-emerald-700",
                    )}
                  >
                    {busy === g.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : gr.action === "pause" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {gr.action === "pause" ? "Pause" : "Run"}
                  </button>
                ) : null}
                <Link href={href} className="inline-flex h-8 items-center gap-1 rounded-full bg-gray-950 px-3 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
                  Open <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
