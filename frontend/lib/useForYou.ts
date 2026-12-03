/**
 * "For you": everything the agents need from a person. Shared by the For you
 * page and the sidebar badge (same SWR keys, so they share requests).
 */
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import {
  HOT_INTENTS,
  outbound,
  type Overview,
  type OverviewSegment,
  type ReplyIntent,
  type TriagedReply,
} from "@/lib/outbound";

export type ForYouTask = {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  due_date?: string | null;
  bucket: "current" | "upcoming" | "pending";
  is_overdue: boolean;
  lead_name: string;
  lead: { id: string; slug?: string | null; name: string; company?: string | null } | null;
};

export type ForYouTasksResponse = {
  results: ForYouTask[];
  count: number;
  summary: { current_count: number; overdue_count: number; tasks_count: number };
};

const REFRESH = { refreshInterval: 30000, shouldRetryOnError: false } as const;
const FOLLOW_UP_AFTER_MS = 2 * 24 * 3600 * 1000;

/** Keys (shared with the home page, Replies page and sidebar). */
export const forYouKeys = {
  overview: (ws: string) => ["outbound-overview", ws] as const,
  replies: (ws: string) => ["outbound-replies", ws, "all"] as const,
  tasks: (ws: string) => ["for-you-tasks", ws] as const,
};

export function useForYou(workspaceId: string | null | undefined) {
  const ws = workspaceId || null;
  const overview = useSWR<Overview | null>(ws ? forYouKeys.overview(ws) : null, () => outbound.getOverview(ws as string), REFRESH);
  const replies = useSWR<TriagedReply[]>(ws ? forYouKeys.replies(ws) : null, () => outbound.listReplies(ws as string, {}), REFRESH);
  const tasks = useSWR<ForYouTasksResponse>(
    ws ? forYouKeys.tasks(ws) : null,
    () => apiClient.getDashboardMyTasks(ws as string, { bucket: "all", page: 1, pageSize: 10 }),
    REFRESH,
  );

  const o = overview.data;
  const blocker: "" | "mailbox" | "credits" = o
    ? ((o.blocker || (o.mailboxes_connected === 0 ? "mailbox" : "")) as "" | "mailbox" | "credits")
    : "";

  const all = replies.data ?? [];
  const drafts = all.filter((r) => r.action === "draft_ready");
  const now = Date.now();
  const followUps = all.filter(
    (r) =>
      Boolean(r.intent && HOT_INTENTS.includes(r.intent as ReplyIntent)) &&
      r.intent !== "meeting" &&
      (r.action === "auto_replied" || r.action === "sent") &&
      Boolean(r.received_at) &&
      now - new Date(r.received_at as string).getTime() > FOLLOW_UP_AFTER_MS,
  );

  const segments: OverviewSegment[] = (o?.segments ?? []).filter(
    (s) => s.status === "paused" && Boolean(s.pause_reason) && !String(s.pause_reason).startsWith("Paused by optimizer"),
  );

  const taskRows = [...(tasks.data?.results ?? [])].sort((a, b) => {
    const rank = (t: ForYouTask) => (t.is_overdue ? 0 : t.bucket === "current" ? 1 : t.bucket === "upcoming" ? 2 : 3);
    return rank(a) - rank(b);
  });
  const tasksDue = (tasks.data?.summary?.current_count ?? 0) + (tasks.data?.summary?.overdue_count ?? 0);

  return {
    overview: o,
    blocker,
    drafts,
    followUps,
    segments,
    tasks: taskRows,
    tasksDue,
    tasksTotal: tasks.data?.count ?? taskRows.length,
    count: (blocker ? 1 : 0) + drafts.length + segments.length + tasksDue,
    loading: (!overview.data && !overview.error) || (!replies.data && !replies.error),
    refresh: () => {
      void overview.mutate();
      void replies.mutate();
      void tasks.mutate();
    },
    mutateTasks: tasks.mutate,
  };
}

/** Badge count for the sidebar: blockers + drafts + segments needing you + tasks due today/overdue. */
export function useForYouCount(workspaceId: string | null | undefined) {
  const { count, loading } = useForYou(workspaceId);
  return { count, loading };
}
