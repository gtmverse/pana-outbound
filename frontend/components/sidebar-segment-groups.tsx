// Sidebar: segments in folders, one folder per website the team worked from.
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, PenLine, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { MANUAL_GROUP_KEY, groupSegmentsByWebsite, type GroupableSegment } from "@/lib/segmentGroups";

const OPEN_GROUPS_KEY = "sidebar:segment-groups-open";
/** Segments listed per folder before "View all". */
const PER_GROUP = 6;
/** Folders listed before "Show more". */
const FOLDERS = 5;

type SidebarSegment = GroupableSegment & { stats?: { waiting?: number } | null };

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
};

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

const DOT: Record<string, string> = {
  active: "bg-emerald-500",
  paused: "bg-amber-400",
  draft: "bg-transparent ring-1 ring-inset ring-gray-400",
  completed: "bg-sky-400",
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
}: Props<T>) {
  const groups = useMemo(() => groupSegmentsByWebsite(segments), [segments]);
  const [showAll, setShowAll] = useState(false);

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
          const live = g.segments.filter((s) => s.status === "active").length;
          const waiting = g.segments.reduce((n, s) => n + (s.stats?.waiting ?? 0), 0);
          const here = g.key === activeGroup;
          const addHref = !manual && newFromSiteHref ? newFromSiteHref(g.key) : null;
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
                  title={manual ? "Event segments, and ones made before a website was set" : `Segments from ${g.label}`}
                  className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-1.5 pr-2 text-left"
                >
                  <ChevronRight
                    className={cn("h-3 w-3 shrink-0 text-gray-400 transition-transform duration-150", open && "rotate-90")}
                    aria-hidden
                  />
                  <SiteIcon host={manual ? "" : g.key} manual={manual} src={manual ? undefined : icons?.[g.key]} />
                  <span className={cn("min-w-0 flex-1 truncate text-[13px] font-medium", here ? "text-gray-950 dark:text-white" : "text-gray-700 dark:text-gray-300")}>
                    {g.label}
                  </span>
                  {/* Status at a glance: who needs you, what's live, how many. */}
                  <span className={cn("flex shrink-0 items-center gap-1.5", addHref && "group-hover/folder:hidden")}>
                    {waiting ? (
                      <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold tabular-nums leading-4 text-amber-800" title={`${waiting} waiting for you`}>
                        {waiting}
                      </span>
                    ) : null}
                    {live ? (
                      <span className="flex items-center gap-1 text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-400" title={`${live} of ${g.segments.length} running`}>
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
                </button>
                {addHref ? (
                  <Link
                    href={addHref}
                    onClick={(e) => onNavigate(e, addHref)}
                    title={`New segment from ${g.label}`}
                    className="absolute right-1.5 hidden h-6 w-6 items-center justify-center rounded-md text-gray-500 hover:bg-black/[0.05] hover:text-gray-900 group-hover/folder:flex dark:hover:bg-white/10 dark:hover:text-white"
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
                  {shown.map((s) => {
                    const href = segmentHref(s.id);
                    const on = s.id === activeSegmentId;
                    const wait = s.stats?.waiting ?? 0;
                    return (
                      <li key={s.id} className="relative">
                        {on ? <span className="absolute -left-[9px] top-1.5 h-[calc(100%-12px)] w-[2px] rounded-full bg-[#3f8f43]" aria-hidden /> : null}
                        <Link
                          href={href}
                          onClick={(e) => onNavigate(e, href)}
                          title={`${s.name}${s.status === "draft" ? " · draft" : ""}`}
                          className={cn(
                            "flex items-center gap-2 rounded-lg px-2 py-[5px] text-[12.5px] transition-colors",
                            on
                              ? "bg-white font-medium text-gray-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:bg-sidebar-accent dark:text-white"
                              : "text-gray-500 hover:bg-white/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-sidebar-accent dark:hover:text-white",
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT[s.status] ?? "bg-gray-300")} aria-label={s.status} />
                          <span className={cn("min-w-0 flex-1 truncate", s.status === "draft" && !on && "italic")}>{s.name}</span>
                          {wait ? (
                            <span className="shrink-0 rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold tabular-nums leading-4 text-amber-800" title={`${wait} waiting for you`}>
                              {wait}
                            </span>
                          ) : s.status === "draft" ? (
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
