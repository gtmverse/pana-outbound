// Which project "Your team" shows: the one you last pressed Run on, while it still runs.
// (setSegmentsRunning remembers it.)
import { MANUAL_GROUP_KEY, groupSegmentsByWebsite, websiteHost, type GroupableSegment } from "@/lib/segmentGroups";
import { isWorking, runState, type Runnable } from "@/lib/segmentRun";

const key = (ws: string) => `pana:home-site:${ws}`;

export function lastRunSite(ws: string): string | null {
  try {
    return window.localStorage.getItem(key(ws));
  } catch {
    return null;
  }
}

/** The site of a set of segments (the first one with a website). */
export function siteOf<T extends GroupableSegment>(segments: T[]) {
  return segments.map((s) => websiteHost(s.source_website)).find(Boolean) || null;
}

export type RunningProject = { key: string; label: string; segments: number; sending: boolean };

/** Projects with work going on, sending ones first, then the most recently active. */
export function runningProjects<T extends GroupableSegment & Runnable>(segments: T[]): RunningProject[] {
  return groupSegmentsByWebsite(segments.filter((s) => s.status !== "stopped"))
    .filter((g) => g.key !== MANUAL_GROUP_KEY && g.segments.some(isWorking))
    .map((g) => ({ key: g.key, label: g.label, segments: g.segments.length, sending: g.segments.some((s) => runState(s) === "sending") }))
    .sort((a, b) => Number(b.sending) - Number(a.sending));
}

/** The one to show: the one you last ran if it still works, else the first running. null when nothing runs. */
export function runningSite(projects: RunningProject[], last: string | null): string | null {
  if (last && projects.some((p) => p.key === last)) return last;
  return projects[0]?.key ?? null;
}

export function rememberSite(ws: string, site: string) {
  try {
    window.localStorage.setItem(`pana:home-site:${ws}`, site);
  } catch {
    /* private mode */
  }
}
