/**
 * The outbound "team": five specialised agents that split the work the backend
 * does (strategy, research, copy, sending, replies). Their live state is derived
 * from the overview, so no extra API calls.
 */
import { Compass, MessageSquareReply, PenLine, Radar, Send, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgentCommandAction, AutostartJob, Overview } from "@/lib/outbound";

export type AgentId = "atlas" | "scout" | "quill" | "relay" | "echo";

export type AgentDef = {
  id: AgentId;
  name: string;
  role: string;
  icon: LucideIcon;
  /** Avatar gradient. */
  gradient: string;
  /** Soft tint for chips and rings. */
  tint: string;
  text: string;
};

export const AGENTS: Record<AgentId, AgentDef> = {
  atlas: {
    id: "atlas",
    name: "Atlas",
    role: "Strategist",
    icon: Compass,
    gradient: "from-violet-500 to-indigo-500",
    tint: "bg-violet-50 dark:bg-violet-950/30",
    text: "text-violet-700 dark:text-violet-300",
  },
  scout: {
    id: "scout",
    name: "Scout",
    role: "Researcher",
    icon: Radar,
    gradient: "from-sky-500 to-cyan-400",
    tint: "bg-sky-50 dark:bg-sky-950/30",
    text: "text-sky-700 dark:text-sky-300",
  },
  quill: {
    id: "quill",
    name: "Quill",
    role: "Copywriter",
    icon: PenLine,
    gradient: "from-amber-400 to-yellow-500",
    tint: "bg-amber-50 dark:bg-amber-950/30",
    text: "text-amber-700 dark:text-amber-300",
  },
  relay: {
    id: "relay",
    name: "Relay",
    role: "Outreach",
    icon: Send,
    gradient: "from-emerald-500 to-teal-400",
    tint: "bg-emerald-50 dark:bg-emerald-950/30",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  echo: {
    id: "echo",
    name: "Echo",
    role: "Replies",
    icon: MessageSquareReply,
    gradient: "from-pink-500 to-rose-500",
    tint: "bg-pink-50 dark:bg-pink-950/30",
    text: "text-pink-700 dark:text-pink-300",
  },
};

export const AGENT_ORDER: AgentId[] = ["atlas", "scout", "quill", "relay", "echo"];

export function AgentAvatar({
  id,
  size = "md",
  working = false,
  className,
}: {
  id: AgentId;
  size?: "xs" | "sm" | "md" | "lg";
  working?: boolean;
  className?: string;
}) {
  const a = AGENTS[id];
  const dims = { xs: "h-5 w-5", sm: "h-7 w-7", md: "h-9 w-9", lg: "h-11 w-11" }[size];
  const icon = { xs: "h-2.5 w-2.5", sm: "h-3.5 w-3.5", md: "h-4 w-4", lg: "h-5 w-5" }[size];
  return (
    <span className={cn("relative inline-flex shrink-0", className)} title={`${a.name} · ${a.role}`}>
      {working ? (
        <span className={cn("absolute -inset-0.5 animate-pulse rounded-full bg-gradient-to-br opacity-40 blur-[3px]", a.gradient)} />
      ) : null}
      <span
        className={cn(
          "relative flex items-center justify-center rounded-full bg-gradient-to-br text-white shadow-sm ring-2 ring-white dark:ring-card",
          a.gradient,
          dims,
        )}
      >
        <a.icon className={icon} />
      </span>
    </span>
  );
}

export function AgentStack({ ids = AGENT_ORDER, size = "xs" }: { ids?: AgentId[]; size?: "xs" | "sm" }) {
  return (
    <span className="flex -space-x-1.5">
      {ids.map((id) => (
        <AgentAvatar key={id} id={id} size={size} />
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Live state                                                          */
/* ------------------------------------------------------------------ */

export type AgentStatus = "working" | "idle" | "waiting" | "blocked";

export type AgentState = {
  id: AgentId;
  status: AgentStatus;
  /** What it's doing right now, in its own words. */
  doing: string;
  /** One headline number. */
  stat: string;
  lastAt: string | null;
};

const STEP_AGENT: Record<string, AgentId> = {
  learn: "atlas",
  segments: "atlas",
  prospects: "scout",
  emails: "quill",
  send: "relay",
};

export function stepAgent(key: string): AgentId {
  return STEP_AGENT[key] ?? "atlas";
}

const KEYWORD_AGENT: [RegExp, AgentId][] = [
  [/^found /i, "scout"],
  [/^(wrote|drafted)/i, "quill"],
  [/^(emailed|queued)/i, "relay"],
  [/(replied|^answered|^agent answered)/i, "echo"],
  [/^(paused|scaling)/i, "atlas"],
];

export function activityAgent(item: { text: string; agent?: string }): AgentId {
  if (item.agent && item.agent in AGENTS) return item.agent as AgentId;
  return KEYWORD_AGENT.find(([re]) => re.test(item.text))?.[1] ?? "atlas";
}

/** Which agent carried out a command action. */
export function actionAgent(action: AgentCommandAction): AgentId {
  if (action.type === "add_segment") return "scout";
  if (action.type === "set_reply_mode" || action.type === "set_booking_url") return "echo";
  return "atlas";
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function agentStates(
  overview: Overview | null | undefined,
  { drafts = 0, job }: { drafts?: number; job?: AutostartJob | null } = {},
): AgentState[] {
  const c = overview?.counts ?? { prospects: 0, emailed: 0, replies: 0, hot_leads: 0, meetings: 0 };
  const segments = overview?.segments ?? [];
  const active = segments.filter((s) => s.status === "active");
  const paused = segments.filter((s) => s.status === "paused").length;
  const scaling = segments.filter((s) => s.performance === "scaling").length;
  const blocker = overview?.blocker || (overview && overview.mailboxes_connected === 0 ? "mailbox" : "");
  const activity = overview?.activity ?? [];
  const last = (id: AgentId) => activity.find((a) => activityAgent(a) === id)?.at ?? null;
  const top = active[0]?.name;

  const state: Record<AgentId, AgentState> = {
    atlas: {
      id: "atlas",
      status: active.length ? "working" : segments.length ? "waiting" : "idle",
      doing: active.length
        ? `Watching ${plural(active.length, "segment")}${scaling ? `, scaling ${scaling}` : ""} and moving budget to what replies`
        : segments.length
          ? "Every segment is paused. Tell me who to target next."
          : "Waiting for your website to plan the first segments",
      stat: `${plural(segments.length, "segment")}${paused ? ` · ${paused} paused` : ""}`,
      lastAt: last("atlas"),
    },
    scout: {
      id: "scout",
      status: active.length ? "working" : "idle",
      doing: top ? `Searching for more people in “${top}”` : "Ready to search once a segment is live",
      stat: `${plural(c.prospects, "prospect")} found`,
      lastAt: last("scout"),
    },
    quill: {
      id: "quill",
      status: active.length ? "working" : "idle",
      doing: active.length ? "Researching each prospect and writing a personal first line" : "Ready to write once prospects arrive",
      stat: `${plural(active.length, "sequence")} live`,
      lastAt: last("quill"),
    },
    relay: {
      id: "relay",
      status: blocker ? "blocked" : active.length ? "working" : "idle",
      doing:
        blocker === "mailbox"
          ? "Waiting for a mailbox to send from"
          : blocker === "credits"
            ? "Paused: out of credits"
            : active.length
              ? "Sending a few at a time, inside safe daily limits"
              : "Nothing to send right now",
      stat: `${plural(c.emailed, "email")} sent`,
      lastAt: last("relay"),
    },
    echo: {
      id: "echo",
      status: drafts ? "waiting" : c.emailed ? "working" : "idle",
      doing: drafts
        ? `${plural(drafts, "reply draft")} waiting for your approval`
        : c.replies
          ? "Watching the inbox and answering interested prospects"
          : "Watching the inbox for the first replies",
      stat: `${plural(c.replies, "reply", "replies")} · ${c.hot_leads} hot`,
      lastAt: last("echo"),
    },
  };

  // While the setup job runs, the agent on the current step is the busy one.
  if (job && job.status === "running") {
    const step = job.steps?.find((s) => s.status === "running");
    if (step) {
      const id = stepAgent(step.key);
      state[id] = { ...state[id], status: "working", doing: step.label };
    }
  }
  return AGENT_ORDER.map((id) => state[id]);
}

export const STATUS_LABEL: Record<AgentStatus, string> = {
  working: "Working",
  idle: "Idle",
  waiting: "Needs you",
  blocked: "Blocked",
};

export const STATUS_DOT: Record<AgentStatus, string> = {
  working: "bg-emerald-500",
  idle: "bg-gray-300 dark:bg-gray-600",
  waiting: "bg-amber-500",
  blocked: "bg-red-500",
};
