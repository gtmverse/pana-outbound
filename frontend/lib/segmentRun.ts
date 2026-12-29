// Is a segment working, and pausing / running segments (sidebar, Project, Live).
import { outbound } from "@/lib/outbound";

/**
 * sending: live, emails go out.
 * finding: set up before a mailbox; still finding people and writing their emails.
 * paused:  stopped by you (or the team pause, or a problem).
 * idle:    not started, finished or stopped: nothing to pause or run.
 */
export type RunState = "sending" | "finding" | "paused" | "idle";

export type Runnable = { status: string; auto_created?: boolean };

export function runState(c: Runnable): RunState {
  if (c.status === "active") return "sending";
  if (c.status === "draft" && c.auto_created) return "finding";
  if (c.status === "paused") return "paused";
  return "idle";
}

export const isWorking = (c: Runnable) => {
  const s = runState(c);
  return s === "sending" || s === "finding";
};

export const RUN_LABEL: Record<RunState, string> = {
  sending: "Sending",
  finding: "Finding people",
  paused: "Paused",
  idle: "Not started",
};

/**
 * Pause (run=false) or run these segments. Returns how many worked and the errors.
 * Running a project's segments (site) makes it the one "Your team" shows.
 */
export async function setSegmentsRunning(ws: string, ids: string[], run: boolean, site?: string | null) {
  const results = await Promise.allSettled(
    ids.map((id) => (run ? outbound.resumeCampaign(ws, id) : outbound.pauseCampaign(ws, id))),
  );
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => r.reason);
  const ok = ids.length - failed.length;
  if (run && ok && site && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`pana:home-site:${ws}`, site);
    } catch {
      /* private mode */
    }
  }
  return { ok, failed };
}

/** What a group of segments is doing, for one status line and one Pause/Run button. */
export function groupRun<T extends Runnable & { id: string }>(segments: T[]) {
  const working = segments.filter(isWorking);
  const paused = segments.filter((s) => runState(s) === "paused");
  const sending = segments.filter((s) => runState(s) === "sending").length;
  return {
    working,
    paused,
    sending,
    finding: working.length - sending,
    /** The button: pause what works, else run what's paused, else nothing. */
    action: working.length ? ("pause" as const) : paused.length ? ("run" as const) : null,
    ids: (working.length ? working : paused).map((s) => s.id),
  };
}
