// Sidebar: segments in folders, one folder per website the team worked from.
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import Link from "next/link";
import { ChevronRight, Globe, PenLine } from "lucide-react";
import { cn } from "@/lib/utils";
import { MANUAL_GROUP_KEY, groupSegmentsByWebsite, type GroupableSegment } from "@/lib/segmentGroups";

const OPEN_GROUPS_KEY = "sidebar:segment-groups-open";
/** Segments listed per folder before "View all". */
const PER_GROUP = 6;

type Props<T extends GroupableSegment> = {
  segments: T[];
  segmentHref: (id: string) => string;
  activeSegmentId: string | null;
  allHref: string;
  onNavigate: (e: MouseEvent<HTMLAnchorElement>, href: string) => void;
};

export function SidebarSegmentGroups<T extends GroupableSegment>({
  segments,
  segmentHref,
  activeSegmentId,
  allHref,
  onNavigate,
}: Props<T>) {
  const groups = useMemo(() => groupSegmentsByWebsite(segments), [segments]);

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

  if (!groups.length) return null;

  return (
    <ul className="mt-1 space-y-0.5 pl-2">
      {groups.map((g) => {
        const open = isOpen(g.key);
        const shown = g.segments.slice(0, PER_GROUP);
        const FolderIcon = g.key === MANUAL_GROUP_KEY ? PenLine : Globe;
        const live = g.segments.filter((s) => s.status === "active").length;
        return (
          <li key={g.key}>
            <button
              type="button"
              onClick={() => toggle(g.key)}
              aria-expanded={open}
              title={g.key === MANUAL_GROUP_KEY ? "Segments you made by hand" : `Segments from ${g.label}`}
              className="group/folder flex w-full items-center gap-2 rounded-lg py-1.5 pl-2 pr-2.5 text-left text-[13px] text-gray-700 transition-colors hover:bg-white/70 hover:text-gray-950 dark:text-gray-300 dark:hover:bg-sidebar-accent dark:hover:text-white"
            >
              <ChevronRight
                className={cn("h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform duration-150", open && "rotate-90")}
                aria-hidden
              />
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white text-gray-500 shadow-[0_0_0_1px_rgba(0,0,0,0.06)] dark:bg-white/10 dark:text-gray-300 dark:shadow-none">
                <FolderIcon className="h-3 w-3" aria-hidden />
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{g.label}</span>
              <span
                className="shrink-0 text-[11px] tabular-nums text-gray-400"
                title={`${live} of ${g.segments.length} running`}
              >
                {g.segments.length}
              </span>
            </button>

            {open ? (
              <ul className="mb-1 ml-[15px] mt-0.5 space-y-0.5 border-l border-black/[0.07] pl-2.5 dark:border-white/10">
                {shown.map((s) => {
                  const href = segmentHref(s.id);
                  const on = s.id === activeSegmentId;
                  return (
                    <li key={s.id}>
                      <Link
                        href={href}
                        onClick={(e) => onNavigate(e, href)}
                        title={s.name}
                        className={cn(
                          "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors",
                          on
                            ? "bg-white font-medium text-gray-950 shadow-sm dark:bg-sidebar-accent dark:text-white"
                            : "text-gray-500 hover:bg-white/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-sidebar-accent dark:hover:text-white",
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            s.status === "active" ? "bg-emerald-500" : s.status === "paused" ? "bg-amber-500" : "bg-gray-300",
                          )}
                          aria-label={s.status}
                        />
                        <span className="truncate">{s.name}</span>
                      </Link>
                    </li>
                  );
                })}
                {g.segments.length > shown.length ? (
                  <li>
                    <Link
                      href={allHref}
                      onClick={(e) => onNavigate(e, allHref)}
                      className="block px-2.5 py-1 text-[12px] font-medium text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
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
  );
}
