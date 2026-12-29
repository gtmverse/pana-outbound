// Sidebar: segments in folders, one folder per website the team worked from.
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, ChevronRight, Loader2, Pause, PenLine, Play, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { MANUAL_GROUP_KEY, groupSegmentsByWebsite, type GroupableSegment } from "@/lib/segmentGroups";
import { RUN_LABEL, groupRun, runState, type RunState } from "@/lib/segmentRun";

const OPEN_GROUPS_KEY = "sidebar:segment-groups-open";
/** Segments listed per folder before "View all". */
const PER_GROUP = 6;
/** Folders listed before "Show more". */
const FOLDERS = 5;

type SidebarSegment = GroupableSegment & { stats?: { waiting?: number } | null; auto_created?: boolean };

type Props<T extends SidebarSegment> = {
  segments: T[];
  segmentHref: (id: string) => string;
  activeSegmentId: string | null;
  allHref: string;
  /** host -> icon URL ("" = the site has none); undefined while loading. */
  icons?: Record<string, string>;
  /** A website's own page: its segments, numbers and ways to add more. */
  siteHref?: (host: string) => string;
  /** Start a new segment for a website. */
  newFromSiteHref?: (host: string) => string;
  newHref?: string;
  onNavigate: (e: MouseEvent<HTMLAnchorElement>, href: string) => void;
  /** A project's (folder key) or segment's running work: the Project workspace for it. */
  workHref?: (scope: { site?: string; segment?: string }) => string;
  /** Pause (run=false) or resume these segments. */
  onRun?: (ids: string[], run: boolean) => Promise<unknown>;
};

/** Pause / run button shown on hover. */
function RunButton({ running, busy, label, onClick, className }: { running: boolean; busy: boolean; label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      title={`${running ? "Pause" : "Run"} ${label}`}
      aria-label={`${running ? "Pause" : "Run"} ${label}`}
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-60",
        running
          ? "text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40"
          : "text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40",
        className,
      )}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
    </button>
  );
}

const MONO = ["bg-[#e8f3dc] text-[#2f6b1f]", "bg-sky-100 text-sky-700", "bg-violet-100 text-violet-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700"];

/** The site's own favicon; its first letter when it has none. */
function SiteIcon({ host, manual, src }: { host: string; manual: boolean; src?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const tile = "flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-[7px] bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.07),0_1px_2px_rgba(0,0,0,0.05)] dark:bg-white/10 dark:shadow-none";
  if (manual) {
    return (
      <span className={cn(tile, "text-gray-500 dark:text-gray-300")}>
        <PenLine className="h-3 w-3" aria-hidden />
      </span>
    );
  }
  if (failed || !host || !src) {
    const tone = MONO[[...host].reduce((a, c) => a + c.charCodeAt(0), 0) % MONO.length];
    return <span className={cn(tile, "text-[11px] font-bold uppercase shadow-none", tone)}>{host.charAt(0) || "?"}</span>;
  }
  return (
    <span className={tile}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        className="h-[18px] w-[18px] rounded-[4px] object-contain"
        onError={() => setFailed(true)}
        onLoad={(e) => {
          // Some sites answer /favicon.ico with a 1×1 or blank image.
          if (e.currentTarget.naturalWidth < 8) setFailed(true);
        }}
      />
    </span>
  );
}

const DOT: Record<RunState, string> = {
  sending: "bg-emerald-500",
  finding: "bg-sky-500 animate-pulse",
  paused: "bg-amber-400",
  idle: "bg-transparent ring-1 ring-inset ring-gray-400",
};

export function SidebarSegmentGroups<T extends SidebarSegment>({
  segments,
  segmentHref,
  activeSegmentId,
  allHref,
  icons,
  siteHref,
  newFromSiteHref,
  newHref,
  onNavigate,
  workHref,
  onRun,
}: Props<T>) {
  const groups = useMemo(() => groupSegmentsByWebsite(segments), [segments]);
  const [showAll, setShowAll] = useState(false);
  // Keys (segment ids or folder keys) with a pause/run on its way.
  const [busy, setBusy] = useState<string[]>([]);
  const run = async (key: string, ids: string[], on: boolean) => {
    if (!onRun || !ids.length) return;
    setBusy((b) => [...b, key]);
    try {
      await onRun(ids, on);
    } finally {
      setBusy((b) => b.filter((k) => k !== key));
    }
  };

  // Which folders are open, remembered per browser. null = not chosen yet.
  const [openKeys, setOpenKeys] = useState<string[] | null>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(OPEN_GROUPS_KEY) || "null");
      if (Array.isArray(saved)) setOpenKeys(saved.filter((k) => typeof k === "string"));
    } catch {
      /* storage unavailable */
    }
  }, []);

  const activeGroup = groups.find((g) => g.segments.some((s) => s.id === activeSegmentId))?.key;
  // Until the user opens or closes one: the newest folder is open.
  const isOpen = (key: string) => key === activeGroup || (openKeys ?? (groups[0] ? [groups[0].key] : [])).includes(key);

  const toggle = (key: string) => {
    const current = openKeys ?? (groups[0] ? [groups[0].key] : []);
    const next = isOpen(key) ? current.filter((k) => k !== key) : [...current, key];
    setOpenKeys(next);
    try {
      localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  if (!groups.length) {
    return newHref ? (
      <Link
        href={newHref}
        onClick={(e) => onNavigate(e, newHref)}
        className="mx-2 mt-1 flex items-center gap-2 rounded-xl border border-dashed border-black/10 px-3 py-2.5 text-[12px] text-gray-500 transition-colors hover:border-black/20 hover:bg-white/60 hover:text-gray-900 dark:border-white/10 dark:hover:bg-sidebar-accent dark:hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" /> Start your first segment
      </Link>
    ) : null;
  }

  // Keep the folder you're in visible even when it's past the cut.
  const visible = showAll ? groups : groups.filter((g, i) => i < FOLDERS || g.key === activeGroup);
  const hidden = groups.length - visible.length;

  return (
    <div className="mt-1 pl-2">
      <ul className="space-y-0.5">
        {visible.map((g) => {
          const open = isOpen(g.key);
          const manual = g.key === MANUAL_GROUP_KEY;
          const shown = g.segments.slice(0, PER_GROUP);
          const gr = groupRun(g.segments);
          const live = gr.working.length;
          const waiting = g.segments.reduce((n, s) => n + (s.stats?.waiting ?? 0), 0);
          const here = g.key === activeGroup;
          const addHref = !manual && newFromSiteHref ? newFromSiteHref(g.key) : null;
          // Pause everything working; when nothing works, run what was paused.
          const folderRun = onRun && gr.action ? { running: gr.action === "pause", ids: gr.ids } : null;
          return (
            <li key={g.key}>
              <div
                className={cn(
                  "group/folder relative flex items-center rounded-xl transition-colors",
                  here && !open ? "bg-white/80 dark:bg-sidebar-accent" : "hover:bg-white/70 dark:hover:bg-sidebar-accent",
                )}
              >
                <button
                  type="button"
                  onClick={() => toggle(g.key)}
                  aria-expanded={open}
                  aria-label={`${open ? "Close" : "Open"} ${g.label}`}
                  className="flex h-8 shrink-0 items-center py-1.5 pl-1.5 pr-0.5"
                >
                  <ChevronRight
                    className={cn("h-3 w-3 shrink-0 text-gray-400 transition-transform duration-150", open && "rotate-90")}
                    aria-hidden
                  />
                </button>
                {/* Pause / run sits on the left, away from "+" (new segment) on the right. */}
                {folderRun ? (
                  <RunButton
                    running={folderRun.running}
                    busy={busy.includes(g.key)}
                    label={folderRun.running ? `${g.label} (${live} running)` : `${g.label} (${gr.paused.length} paused)`}
                    onClick={() => void run(g.key, folderRun.ids, !folderRun.running)}
                  />
                ) : (
                  <span className="h-6 w-6 shrink-0" aria-hidden />
                )}
                {(() => {
                  const label = (
                  <>
                  <SiteIcon host={manual ? "" : g.key} manual={manual} src={manual ? undefined : icons?.[g.key]} />
                  <span className={cn("min-w-0 flex-1 truncate text-[13px] font-medium", here ? "text-gray-950 dark:text-white" : "text-gray-700 dark:text-gray-300")}>
                    {g.label}
                  </span>
                  {/* Status at a glance: who needs you, what's live, how many. */}
                  <span className="flex shrink-0 items-center gap-1.5">
                    {waiting ? (
                      <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold tabular-nums leading-4 text-amber-800" title={`${waiting} waiting for you`}>
                        {waiting}
                      </span>
                    ) : null}
                    {live ? (
                      <span className="flex items-center gap-1 text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-400" title={`${live} of ${g.segments.length} running${gr.finding ? ` (${gr.finding} finding people before a mailbox)` : ""}`}>
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        </span>
                        {live}/{g.segments.length}
                      </span>
                    ) : (
                      <span className="text-[11px] tabular-nums text-gray-400" title="None running">{g.segments.length}</span>
                    )}
                  </span>
                  </>
                  );
                  const cls = "flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-1.5 pr-2 text-left";
                  if (!workHref) return <button type="button" onClick={() => toggle(g.key)} title={manual ? "Event segments, and ones made before a website was set" : `Segments from ${g.label}`} className={cls}>{label}</button>;
                  const work = workHref({ site: g.key });
                  return (
                    <Link
                      href={work}
                      onClick={(e) => {
                        if (!open) toggle(g.key);
                        onNavigate(e, work);
                      }}
                      title={`Open ${g.label}: its running work`}
                      className={cls}
                    >
                      {label}
                    </Link>
                  );
                })()}
                {addHref ? (
                  <Link
                    href={addHref}
                    onClick={(e) => onNavigate(e, addHref)}
                    title={`New segment from ${g.label}`}
                    className="mr-1 hidden h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-black/[0.05] hover:text-gray-900 group-hover/folder:flex dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span className="sr-only">New segment from {g.label}</span>
                  </Link>
                ) : null}
              </div>

              {open ? (
                <ul className="mb-1.5 ml-[17px] mt-0.5 space-y-px border-l border-black/[0.07] pl-2 dark:border-white/10">
                  {!manual && siteHref ? (
                    <li>
                      <Link
                        href={siteHref(g.key)}
                        onClick={(e) => onNavigate(e, siteHref(g.key))}
                        className="flex items-center gap-2 rounded-lg px-2 py-[5px] text-[12px] font-medium text-gray-500 transition-colors hover:bg-white/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-sidebar-accent dark:hover:text-white"
                      >
                        <ArrowUpRight className="h-3 w-3 shrink-0" /> Overview
                      </Link>
                    </li>
                  ) : null}
                  {workHref ? (
                    <li>
                      <Link
                        href={workHref({ site: g.key })}
                        onClick={(e) => onNavigate(e, workHref({ site: g.key }))}
                        className="flex items-center gap-2 rounded-lg px-2 py-[5px] text-[12px] font-medium text-gray-500 transition-colors hover:bg-white/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-sidebar-accent dark:hover:text-white"
                      >
                        <Activity className="h-3 w-3 shrink-0" /> Running work
                        {live ? <span className="ml-auto text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">{live} live</span> : null}
                      </Link>
                    </li>
                  ) : null}
                  {shown.map((s) => {
                    const href = segmentHref(s.id);
                    const on = s.id === activeSegmentId;
                    const wait = s.stats?.waiting ?? 0;
                    const state = runState(s);
                    const canRun = !!onRun && state !== "idle";
                    const working = state === "sending" || state === "finding";
                    return (
                      <li key={s.id} className="relative flex items-center gap-0.5">
                        {on ? <span className="absolute -left-[9px] top-1.5 h-[calc(100%-12px)] w-[2px] rounded-full bg-[#3f8f43]" aria-hidden /> : null}
                        {canRun ? (
                          <RunButton
                            running={working}
                            busy={busy.includes(s.id)}
                            label={s.name}
                            onClick={() => void run(s.id, [s.id], !working)}
                          />
                        ) : onRun ? (
                          <span className="h-6 w-6 shrink-0" aria-hidden />
                        ) : null}
                        <Link
                          href={href}
                          onClick={(e) => onNavigate(e, href)}
                          title={`${s.name} · ${RUN_LABEL[state]}`}
                          className={cn(
                            "flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-[5px] text-[12.5px] transition-colors",
                            on
                              ? "bg-white font-medium text-gray-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:bg-sidebar-accent dark:text-white"
                              : "text-gray-500 hover:bg-white/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-sidebar-accent dark:hover:text-white",
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT[state])} aria-label={RUN_LABEL[state]} />
                          <span className={cn("min-w-0 flex-1 truncate", state === "idle" && s.status === "draft" && !on && "italic")}>{s.name}</span>
                          {wait ? (
                            <span className="shrink-0 rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold tabular-nums leading-4 text-amber-800" title={`${wait} waiting for you`}>
                              {wait}
                            </span>
                          ) : state === "idle" && s.status === "draft" ? (
                            <span className="shrink-0 text-[10px] font-medium text-gray-400">Draft</span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                  {g.segments.length > shown.length ? (
                    <li>
                      <Link
                        href={allHref}
                        onClick={(e) => onNavigate(e, allHref)}
                        className="block px-2 py-1 text-[12px] font-medium text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                      >
                        View all {g.segments.length}
                      </Link>
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {hidden > 0 || (showAll && groups.length > FOLDERS) ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-0.5 w-full rounded-lg px-2 py-1 text-left text-[12px] font-medium text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
        >
          {showAll ? "Show fewer" : `Show ${hidden} more website${hidden === 1 ? "" : "s"}`}
        </button>
      ) : null}
    </div>
  );
}
