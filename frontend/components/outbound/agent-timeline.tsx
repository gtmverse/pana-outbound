/**
 * The agents' activity as a timeline: grouped by day, one avatar per entry
 * (bursts of the same event collapse into one expandable row),
 * keyset-paginated from /outbound/activity/ and loaded as you scroll.
 * Used for the whole team (home), one prospect, or one segment.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import useSWRInfinite from "swr/infinite";
import {
  Bot,
  CheckCheck,
  ChevronDown,
  Gauge,
  Loader2,
  Mail,
  MailCheck,
  MessageSquare,
  Pause,
  PenLine,
  Play,
  Search,
  Lock,
  Send,
  Target,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { outbound, type ActivityItem, type ActivityPage } from "@/lib/outbound";
import { AGENTS, AgentAvatar, activityAgent } from "@/components/outbound/agents";

const KIND: Record<string, { label: string; icon: LucideIcon }> = {
  found_prospect: { label: "Found", icon: Search },
  locked_prospect: { label: "Locked", icon: Lock },
  wrote_email: { label: "Wrote", icon: PenLine },
  wrote_sequence: { label: "Sequence", icon: PenLine },
  queued_email: { label: "Queued", icon: Mail },
  emailed: { label: "Sent", icon: Send },
  reply_received: { label: "Reply", icon: MessageSquare },
  drafted_reply: { label: "Draft ready", icon: PenLine },
  answered_reply: { label: "Answered", icon: MailCheck },
  segment_created: { label: "New segment", icon: Target },
  segment_paused: { label: "Paused", icon: Pause },
  segment_resumed: { label: "Resumed", icon: Play },
  segment_completed: { label: "Finished", icon: CheckCheck },
  segment_scaling: { label: "Scaling", icon: TrendingUp },
  capacity_shifted: { label: "Budget", icon: Gauge },
  command: { label: "Your request", icon: Bot },
};

/** Kinds that arrive in bursts; three or more in a row collapse into one row. */
const BURST: Record<string, (n: number) => string> = {
  found_prospect: (n) => `Found ${n} prospects`,
  locked_prospect: (n) => `${n} prospects locked: waiting for Apollo to unlock`,
  wrote_email: (n) => `Wrote ${n} personalised emails`,
  queued_email: (n) => `Queued ${n} emails`,
  emailed: (n) => `Sent ${n} emails`,
};
const MIN_BURST = 3;

/** Events about an email open the prospect's Emails tab; the rest open the prospect. */
const EMAIL_KINDS = new Set(["wrote_email", "queued_email", "emailed", "reply_received", "drafted_reply", "answered_reply"]);

/** The entry's text, linked to the prospect it is about (if any). */
function ItemText({ item, workspaceId, lead, onOpenEmails }: { item: ActivityItem; workspaceId: string; lead?: string; onOpenEmails?: () => void }) {
  const isEmail = Boolean(item.kind && EMAIL_KINDS.has(item.kind));
  const linkClass = "text-left underline-offset-2 hover:text-gray-950 hover:underline dark:hover:text-foreground";
  if (lead) {
    // Already on this prospect's page: switch tab instead of navigating.
    return isEmail && onOpenEmails ? (
      <button type="button" onClick={onOpenEmails} className={linkClass}>{item.text}</button>
    ) : (
      <>{item.text}</>
    );
  }
  if (!item.lead_id) return <>{item.text}</>;
  return (
    <Link href={workspacePath(workspaceId, `/leads/${item.lead_id}${isEmail ? "?tab=emails" : ""}`)} className={linkClass}>
      {item.text}
    </Link>
  );
}

type Row = { kind: "one"; item: ActivityItem } | { kind: "burst"; items: ActivityItem[] };

/** Collapse consecutive same-agent, same-kind bursts so a run doesn't flood the feed. */
function toRows(items: ActivityItem[]): Row[] {
  const rows: Row[] = [];
  let i = 0;
  while (i < items.length) {
    const it = items[i];
    let j = i + 1;
    if (it.kind && BURST[it.kind]) {
      const agent = activityAgent(it);
      while (j < items.length && items[j].kind === it.kind && activityAgent(items[j]) === agent) j++;
    }
    if (j - i >= MIN_BURST) rows.push({ kind: "burst", items: items.slice(i, j) });
    else for (let k = i; k < j; k++) rows.push({ kind: "one", item: items[k] });
    i = j;
  }
  return rows;
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return clock(iso);
}

export function AgentTimeline({
  workspaceId,
  lead,
  campaign,
  pageSize = 15,
  maxHeight,
  fill = false,
  compact = false,
  live = false,
  fallback,
  emptyText = "Nothing yet. The team's work shows up here as it happens.",
  refreshMs = 30000,
  onOpenEmails,
}: {
  workspaceId: string;
  lead?: string;
  campaign?: string;
  pageSize?: number;
  /** Scroll inside a fixed-height panel (e.g. a sidebar). Omit to grow with the page. */
  maxHeight?: number;
  /** Fill the parent's height and scroll inside it (the parent sets the height). */
  fill?: boolean;
  compact?: boolean;
  /** Show a "working now" row on top. */
  live?: boolean;
  /** Shown if the activity endpoint isn't available. */
  fallback?: ActivityItem[];
  emptyText?: string;
  /** How often to re-check the newest page (the Live page uses a few seconds). */
  refreshMs?: number;
  /** On a prospect page: opens its Emails tab. */
  onOpenEmails?: () => void;
}) {
  const getKey = (index: number, prev: ActivityPage | null) => {
    if (prev && !prev.next) return null;
    return ["outbound-activity", workspaceId, lead ?? "", campaign ?? "", index === 0 ? null : prev?.next ?? null] as const;
  };
  const { data, error, size, setSize, isValidating } = useSWRInfinite<ActivityPage>(
    getKey,
    ([, ws, l, c, cursor]) => outbound.listActivity(ws as string, cursor as string | null, pageSize, { lead: (l as string) || undefined, campaign: (c as string) || undefined }),
    { refreshInterval: refreshMs, shouldRetryOnError: false, revalidateFirstPage: true },
  );

  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 60000);
    return () => clearInterval(id);
  }, []);

  const pages = data ?? [];
  const seen = new Set<string>();
  const items: ActivityItem[] =
    error && !pages.length
      ? fallback ?? []
      : pages.flatMap((p) => p.results ?? []).filter((it) => {
          const key = it.id ?? `${it.at}-${it.text}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
  const hasMore = !error && pages.length > 0 && Boolean(pages[pages.length - 1]?.next);
  const loadingMore = isValidating && size > pages.length;

  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = sentinelRef.current;
    if (!target || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !loadingMore) void setSize((n) => n + 1);
      },
      { root: maxHeight || fill ? scrollRef.current : null, rootMargin: "160px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, setSize, items.length, maxHeight, fill]);

  if (!data && !error) {
    return (
      <div className="space-y-4" aria-hidden>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <div className="h-8 w-8 animate-pulse rounded-full bg-gray-100 dark:bg-muted" />
            <div className="flex-1 space-y-2 pt-1">
              <div className="h-2.5 w-24 animate-pulse rounded bg-gray-100 dark:bg-muted" />
              <div className="h-3 w-3/4 animate-pulse rounded bg-gray-100 dark:bg-muted" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (!items.length) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }

  // Group consecutive items by day.
  const groups: { label: string; items: ActivityItem[] }[] = [];
  for (const it of items) {
    const label = dayLabel(it.at);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(it);
    else groups.push({ label, items: [it] });
  }

  return (
    <div
      ref={scrollRef}
      className={cn((maxHeight || fill) && "custom-sidebar-scrollbar overflow-y-auto overscroll-contain pr-1", fill && "h-full")}
      style={maxHeight ? { maxHeight } : undefined}
    >
      {live ? (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          Team is working now
        </div>
      ) : null}

      <div className="space-y-5">
        {groups.map((g) => (
          <section key={g.label}>
            <div className={cn("mb-2 flex items-center gap-2", (maxHeight || fill) && "sticky top-0 z-20 bg-[#fbfbfc] py-1 dark:bg-background", fill && "bg-white dark:bg-card")}>
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{g.label}</span>
              <span className="h-px flex-1 bg-gray-100 dark:bg-border" />
            </div>
            <ol className="relative">
              {toRows(g.items).map((row, i, rows) => {
                const a = row.kind === "one" ? row.item : row.items[0];
                const id = activityAgent(a);
                const agent = AGENTS[id];
                const kind = a.kind ? KIND[a.kind] : undefined;
                const last = i === rows.length - 1;
                const rowKey = a.id ?? `${a.at}-${i}`;
                const expanded = Boolean(open[rowKey]);
                return (
                  <li key={rowKey} className="relative flex gap-3 pb-4 last:pb-0">
                    {!last ? (
                      <span className="absolute left-[15px] top-9 bottom-1 w-px bg-gray-200 dark:bg-border" />
                    ) : null}
                    <AgentAvatar id={id} size={compact ? "sm" : "md"} className="z-10 mt-0.5" />
                    <div
                      className={cn(
                        "min-w-0 flex-1",
                        !compact && "rounded-xl border border-gray-100 bg-white px-3.5 py-2.5 transition-colors hover:border-gray-200 dark:border-border dark:bg-card",
                      )}
                    >
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="font-semibold text-gray-900 dark:text-foreground">{agent.name}</span>
                        {!compact ? <span className="text-gray-400">· {agent.role}</span> : null}
                        {kind && !compact ? (
                          <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 dark:bg-muted dark:text-muted-foreground">
                            <kind.icon className="h-2.5 w-2.5" />
                            {kind.label}
                          </span>
                        ) : null}
                        <span className="ml-auto shrink-0 text-gray-400" title={new Date(a.at).toLocaleString()}>
                          {compact ? ago(a.at) : clock(a.at)}
                        </span>
                      </div>
                      {row.kind === "one" ? (
                        <p className={cn("mt-0.5 leading-snug text-gray-800 dark:text-foreground", compact ? "text-[13px]" : "text-sm")}>
                          <ItemText item={a} workspaceId={workspaceId} lead={lead} onOpenEmails={onOpenEmails} />
                        </p>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setOpen((o) => ({ ...o, [rowKey]: !o[rowKey] }))}
                            className={cn(
                              "mt-0.5 flex w-full items-center gap-1.5 text-left leading-snug text-gray-800 hover:text-gray-950 dark:text-foreground",
                              compact ? "text-[13px]" : "text-sm",
                            )}
                            aria-expanded={expanded}
                          >
                            <span className="min-w-0 flex-1">{BURST[a.kind as string](row.items.length)}</span>
                            <span className="shrink-0 text-xs text-gray-400">{expanded ? "Hide" : "Show all"}</span>
                            <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform", expanded && "rotate-180")} />
                          </button>
                          {expanded ? (
                            <ul className="mt-2 space-y-1 border-t border-gray-100 pt-2 dark:border-border">
                              {row.items.map((it, k) => (
                                <li key={it.id ?? `${it.at}-${k}`} className="flex gap-2 text-xs text-gray-600 dark:text-muted-foreground">
                                  <span className="min-w-0 flex-1">
                                    <ItemText item={it} workspaceId={workspaceId} lead={lead} onOpenEmails={onOpenEmails} />
                                  </span>
                                  <span className="shrink-0 text-gray-400">{clock(it.at)}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>

      <div ref={sentinelRef} className="h-px" />
      {loadingMore ? (
        <p className="flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading earlier activity…
        </p>
      ) : !hasMore && items.length > pageSize ? (
        <p className="py-3 text-center text-[11px] text-gray-400">That&apos;s everything so far</p>
      ) : null}
    </div>
  );
}
