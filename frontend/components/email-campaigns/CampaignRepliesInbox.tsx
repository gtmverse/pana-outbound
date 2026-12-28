// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import Link from "next/link";
import { useRouter } from "next/router";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Check,
  Linkedin,
  Loader2,
  Mail,
  RotateCcw,
  Inbox,
  MessagesSquare,
  Search,
  Send,
} from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { isEmailCampaignsUiEnabled } from "@/lib/emailCampaignsFeature";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { getAvatarToneFromSeed } from "@/lib/avatar-tone";
import { refreshInboxUnread } from "@/lib/useInboxUnread";
import { ReplyDecision } from "@/components/outbound/agent";

function formatListTime(dt) {
  if (!dt) return "";
  try {
    const d = new Date(dt);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return d.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      });
    }
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  } catch {
    return String(dt);
  }
}

function formatMessageTime(dt) {
  if (!dt) return "";
  try {
    return new Date(dt).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(dt);
  }
}

function dateGroupLabel(dt) {
  if (!dt) return "Earlier";
  try {
    const d = new Date(dt);
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const startOfMsg = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round(
      (startOfToday.getTime() - startOfMsg.getTime()) / 86400000,
    );
    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Yesterday";
    return d.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
    });
  } catch {
    return "Earlier";
  }
}

function getInitials(name = "") {
  return (
    name
      .split(" ")
      .map((n) => n[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase() || "L"
  );
}

/** Same name seed as the leads list avatar, so the circle color matches. */
function leadAvatarSeed(lead, fallback = "") {
  if (lead?.first_name || lead?.last_name) {
    return `${lead.first_name || ""} ${lead.last_name || ""}`.trim();
  }
  return lead?.display_name || lead?.email || fallback || "";
}

function LeadInitials({ name, lead, className }) {
  const tone = getAvatarToneFromSeed(leadAvatarSeed(lead, name));
  return (
    <div
      className={cn(
        "flex items-center justify-center rounded-full font-semibold tracking-wide",
        tone.bg,
        tone.text,
        className,
      )}
    >
      {getInitials(name)}
    </div>
  );
}

function ChannelIcon({ channel, className }) {
  const Icon = channel === "linkedin" ? Linkedin : Mail;
  return (
    <Icon
      className={cn("h-3 w-3 shrink-0 text-muted-foreground/70", className)}
      aria-label={channel === "linkedin" ? "LinkedIn" : "Email"}
    />
  );
}

function sequenceHref(workspaceId, thread) {
  if (!workspaceId || !thread?.sequence_id) return null;
  if (thread.channel === "linkedin") {
    return workspacePath(
      workspaceId,
      `/linkedin-campaigns/sequences/${thread.sequence_id}`,
    );
  }
  // The sequence editor is part of the email campaigns module: no link while
  // that module is hidden, or it would bounce to Settings -> Integrations.
  if (!isEmailCampaignsUiEnabled()) return null;
  return workspacePath(
    workspaceId,
    `/email-campaigns/sequences/${thread.sequence_id}`,
  );
}

function leadHref(workspaceId, leadId) {
  if (!workspaceId || !leadId) return null;
  return workspacePath(workspaceId, `/leads/${leadId}`);
}

function isQuoteStart(line, followingLines) {
  const trimmed = (line || "").trim();
  if (!trimmed) return false;
  if (/^on .+ wrote:$/i.test(trimmed)) return true;
  // Gmail wraps "On <date> <name> wrote:" across lines.
  if (/^on .+/i.test(trimmed)) {
    const window = [trimmed, ...followingLines.slice(0, 3)].join(" ");
    if (/\bwrote:/i.test(window)) return true;
  }
  if (/^>/.test(trimmed)) return true;
  if (/^-{2,}\s*original message\s*-*$/i.test(trimmed)) return true;
  if (/^_{5,}$/.test(trimmed)) return true;
  if (/^from:\s+/i.test(trimmed)) {
    return followingLines.some((next) =>
      /^(sent|date|subject|to):/i.test((next || "").trim()),
    );
  }
  return false;
}

/** Split a reply into the new text and the quoted history clients append. */
function splitQuotedReply(text) {
  const normalized = String(text || "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const quoteStart = lines.findIndex((line, index) =>
    isQuoteStart(line, lines.slice(index + 1, index + 6)),
  );
  if (quoteStart <= 0) {
    return { fresh: normalized.trim(), quoted: "" };
  }
  const fresh = lines.slice(0, quoteStart).join("\n").trim();
  const quoted = lines.slice(quoteStart).join("\n").trim();
  if (!fresh || !quoted) {
    return { fresh: normalized.trim(), quoted: "" };
  }
  return { fresh, quoted };
}

function MessageBody({ text, isOutbound }) {
  const [showQuoted, setShowQuoted] = useState(false);
  const { fresh, quoted } = splitQuotedReply(text);

  if (!fresh && !quoted) {
    return (
      <p className="whitespace-pre-wrap text-sm leading-relaxed">
        <span className="italic opacity-60">(No text content)</span>
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <p className="whitespace-pre-wrap text-sm leading-relaxed">{fresh}</p>
      {quoted ? (
        <div>
          <button
            type="button"
            onClick={() => setShowQuoted((open) => !open)}
            className="cursor-pointer text-[11px] font-medium opacity-60 underline-offset-2 transition-opacity hover:underline hover:opacity-100"
          >
            {showQuoted ? "Hide quoted text" : "•••"}
          </button>
          {showQuoted ? (
            <p
              className={cn(
                "mt-1.5 whitespace-pre-wrap border-l pl-3 text-[12px] leading-relaxed opacity-70",
                isOutbound ? "border-primary-foreground/40" : "border-border",
              )}
            >
              {quoted}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function groupThreadsByDate(threads) {
  const groups = [];
  const indexByLabel = new Map();
  for (const row of threads) {
    const label = dateGroupLabel(row.last_inbound_at || row.updated_at);
    if (!indexByLabel.has(label)) {
      indexByLabel.set(label, groups.length);
      groups.push({ label, threads: [] });
    }
    groups[indexByLabel.get(label)].threads.push(row);
  }
  return groups;
}

function FilterTabs({ channel, setChannel }) {
  return (
    <div
      className="inline-flex items-center rounded-lg bg-muted/70 p-0.5"
      role="tablist"
      aria-label="Channel"
    >
      {FILTER_TABS.map((tab) => {
        const Icon = tab.icon;
        const active = channel === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setChannel(tab.id)}
            className={cn(
              "flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
              active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon ? <Icon className="h-3.5 w-3.5" /> : null}
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

const FILTER_TABS = [
  { id: "all", label: "All" },
  { id: "email", label: "Email", icon: Mail },
  { id: "linkedin", label: "LinkedIn", icon: Linkedin },
];

function useDesktopAlertPermission() {
  const [permission, setPermission] = useState("unsupported");
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setPermission(Notification.permission);
    }
  }, []);
  const request = useCallback(async () => {
    if (!("Notification" in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === "granted") {
        toast.success("Desktop alerts on. We'll notify you when a lead replies.");
      } else if (result === "denied") {
        toast.error("Notifications are blocked. Allow them in your browser's site settings.");
      }
    } catch {
      // Older Safari: callback-only API; ignore.
    }
  }, []);
  return { permission, request };
}

export function CampaignRepliesInbox({ workspaceId }) {
  const router = useRouter();
  const desktopAlerts = useDesktopAlertPermission();
  const [channel, setChannel] = useState("all");
  const [needsAttentionOnly, setNeedsAttentionOnly] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [marking, setMarking] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const listKey = useMemo(() => {
    if (!workspaceId) return null;
    return [
      "campaign-replies",
      workspaceId,
      channel,
      needsAttentionOnly ? "open" : "all",
      search.trim(),
    ].join(":");
  }, [workspaceId, channel, needsAttentionOnly, search]);

  const {
    data: listData,
    isLoading: listLoading,
    mutate: mutateList,
  } = useSWR(
    listKey,
    () =>
      apiClient.getCampaignReplies(workspaceId, {
        channel,
        needs_attention: needsAttentionOnly ? "true" : undefined,
        search: search.trim() || undefined,
        limit: 50,
      }),
    { refreshInterval: 15000 },
  );

  const threads = listData?.results || [];

  // LinkedIn replies otherwise arrive only by webhook or the 5-minute poll;
  // pull them on open and on refresh. The server throttles repeat calls.
  const syncReplies = useCallback(async () => {
    if (!workspaceId) return;
    setSyncing(true);
    try {
      await apiClient.syncCampaignReplies(workspaceId);
    } catch {
      // Showing what's already stored is still useful.
    } finally {
      setSyncing(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    syncReplies().then(() =>
      globalMutate((key) => typeof key === "string" && key.startsWith("campaign-replies:")),
    );
  }, [syncReplies]);

  // Channel filter is exclusive — don't keep an email thread open under LinkedIn.
  useEffect(() => {
    setSelectedId(null);
  }, [channel]);

  // Deep link from a reply toast / desktop notification: ?thread=<id>.
  const threadParam = router.query?.thread;
  useEffect(() => {
    if (!threadParam || typeof threadParam !== "string") return;
    setChannel("all");
    // Set after the channel reset above has run.
    const id = setTimeout(() => setSelectedId(threadParam), 0);
    const { thread: _omit, ...rest } = router.query;
    router.replace({ pathname: router.pathname, query: rest }, undefined, {
      shallow: true,
    });
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadParam]);

  const {
    data: thread,
    isLoading: threadLoading,
    mutate: mutateThread,
  } = useSWR(
    workspaceId && selectedId
      ? `campaign-reply-thread:${workspaceId}:${selectedId}`
      : null,
    () => apiClient.getCampaignReplyThread(workspaceId, selectedId),
    { refreshInterval: 10000 },
  );

  // Keep the open conversation visible after Mark handled (needs-attention
  // filter), but never pin a thread that belongs to a different channel.
  const displayThreads = useMemo(() => {
    if (!selectedId || !thread) return threads;
    if (threads.some((t) => t.id === selectedId)) return threads;
    if (channel !== "all" && thread.channel !== channel) return threads;
    const summary = {
      id: thread.id,
      channel: thread.channel,
      enrollment_id: thread.enrollment_id,
      enrollment_status: thread.enrollment_status,
      sequence_id: thread.sequence_id,
      sequence_name: thread.sequence_name,
      lead: thread.lead,
      subject: thread.subject || "",
      snippet:
        (thread.messages || []).slice().reverse().find((m) => m.snippet)
          ?.snippet || "",
      last_inbound_at: thread.last_inbound_at,
      inbox_handled_at: thread.inbox_handled_at,
      needs_attention: thread.needs_attention,
    };
    return [summary, ...threads];
  }, [threads, selectedId, thread, channel]);

  const grouped = useMemo(
    () => groupThreadsByDate(displayThreads),
    [displayThreads],
  );

  useEffect(() => {
    setDraft("");
  }, [selectedId]);

  async function handleSend() {
    if (!selectedId || !draft.trim() || sending) return;
    setSending(true);
    try {
      await apiClient.replyCampaignThread(workspaceId, selectedId, draft.trim());
      setDraft("");
      toast.success("Reply sent");
      refreshInboxUnread(workspaceId);
      await Promise.all([mutateThread(), mutateList()]);
    } catch (err) {
      toast.error(err?.message || "Failed to send reply");
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleSend();
    }
  }

  async function handleMarkHandled() {
    if (!selectedId || marking) return;
    setMarking(true);
    try {
      await apiClient.markCampaignReplyHandled(workspaceId, selectedId);
      toast.success("Marked as handled");
      refreshInboxUnread(workspaceId);
      await Promise.all([mutateThread(), mutateList()]);
    } catch (err) {
      toast.error(err?.message || "Failed to update thread");
    } finally {
      setMarking(false);
    }
  }

  const selectedSummary =
    displayThreads.find((t) => t.id === selectedId) || thread;
  const seqLink = sequenceHref(workspaceId, selectedSummary);
  const personLink = leadHref(workspaceId, selectedSummary?.lead?.id);
  const displayName =
    thread?.lead?.display_name ||
    selectedSummary?.lead?.display_name ||
    "Lead";
  const displayEmail =
    thread?.lead?.email || selectedSummary?.lead?.email || "";
  const activeChannel = thread?.channel || selectedSummary?.channel;

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-background">
      {/* Conversation list */}
      <aside
        className={cn(
          "flex min-h-0 w-full max-w-full flex-col border-r border-border/60 bg-muted/20 md:w-[340px] md:max-w-[38%] md:min-w-[290px] lg:w-[380px]",
          selectedId ? "hidden md:flex" : "flex",
        )}
      >
        <div className="shrink-0 px-5 pt-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
                Conversations
              </h2>
              {displayThreads.length > 0 ? (
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                  {displayThreads.length}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
            {desktopAlerts.permission === "default" ? (
              <button
                type="button"
                onClick={desktopAlerts.request}
                className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border/70 bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                title="Get a desktop notification when a lead replies"
              >
                <Bell className="h-3.5 w-3.5" />
                Enable alerts
              </button>
            ) : null}
            <button
              type="button"
              onClick={async () => {
                refreshInboxUnread(workspaceId);
                await syncReplies();
                mutateList();
                if (selectedId) mutateThread();
              }}
              disabled={syncing}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border/70 bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="Refresh"
              aria-label="Refresh"
            >
              <RotateCcw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
            </button>
            </div>
          </div>

          <div className="relative mt-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search name, company or campaign"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 rounded-lg border-border/70 bg-background pl-8 text-[13px] shadow-none placeholder:text-muted-foreground/70"
            />
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-b border-border/60 pb-3">
            <FilterTabs channel={channel} setChannel={setChannel} />
            <button
              type="button"
              onClick={() => setNeedsAttentionOnly((v) => !v)}
              aria-pressed={needsAttentionOnly}
              title={needsAttentionOnly ? "Showing replies waiting on you" : "Showing all replies"}
              className={cn(
                "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
                needsAttentionOnly
                  ? "border-primary/30 bg-primary/10 text-primary"
                  : "border-border/70 bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full transition-colors",
                  needsAttentionOnly ? "bg-primary" : "bg-muted-foreground/40",
                )}
              />
              Unhandled
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {listLoading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            </div>
          ) : displayThreads.length === 0 ? (
            <div className="flex flex-col items-center px-8 py-16 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-muted">
                {search.trim() ? (
                  <Search className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <Inbox className="h-5 w-5 text-muted-foreground" />
                )}
              </span>
              <p className="mt-3 text-sm font-semibold text-foreground">
                {search.trim() ? "No matches" : "All caught up"}
              </p>
              <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-muted-foreground">
                {search.trim()
                  ? "Try a different name, company or campaign."
                  : needsAttentionOnly
                    ? "No replies are waiting on you."
                    : "Replies from email and LinkedIn campaigns will appear here."}
              </p>
              {search.trim() ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4 h-8 text-xs"
                  onClick={() => setSearch("")}
                >
                  Clear search
                </Button>
              ) : needsAttentionOnly ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4 h-8 text-xs"
                  onClick={() => setNeedsAttentionOnly(false)}
                >
                  Show all conversations
                </Button>
              ) : null}
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.label}>
                <div className="sticky top-0 z-10 bg-background/90 px-5 pb-1.5 pt-4 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/80 backdrop-blur">
                  {group.label}
                </div>
                <ul className="px-2">
                  {group.threads.map((row) => {
                    const isSelected = selectedId === row.id;
                    const name =
                      row.lead?.display_name || row.lead?.email || "Lead";
                    const company =
                      row.lead?.company || row.sequence_name || "";
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(row.id)}
                          className={cn(
                            "relative flex w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors",
                            isSelected
                              ? "bg-background shadow-sm ring-1 ring-border/70 before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-primary"
                              : "hover:bg-background/70",
                          )}
                        >
                          <LeadInitials
                            name={name}
                            lead={row.lead}
                            className="mt-0.5 h-8 w-8 shrink-0 text-[10px]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={cn(
                                  "truncate text-[13px] text-foreground",
                                  row.needs_attention
                                    ? "font-semibold"
                                    : "font-medium",
                                )}
                              >
                                {name}
                              </span>
                              <span className="flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-muted-foreground">
                                {row.needs_attention ? (
                                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                                ) : null}
                                {formatListTime(row.last_inbound_at)}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <ChannelIcon channel={row.channel} />
                              <p className="truncate text-[12px] text-muted-foreground">
                                {row.subject || company || "—"}
                              </p>
                            </div>
                            <p className="mt-0.5 line-clamp-1 text-[12px] text-muted-foreground/80">
                              {row.snippet || "—"}
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Detail pane */}
      <section
        className={cn(
          "min-h-0 min-w-0 flex-1 flex-col",
          selectedId ? "flex" : "hidden md:flex",
        )}
      >
        {!selectedId ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
              <MessagesSquare className="h-6 w-6 text-primary" strokeWidth={1.75} />
            </span>
            <p className="mt-4 text-base font-semibold text-foreground">
              {displayThreads.length ? "Select a conversation" : "Your inbox is clear"}
            </p>
            <p className="mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Replies to your email and LinkedIn campaigns land here. Answer leads and mark
              threads handled, all from one place.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 px-2.5 py-1">
                <Mail className="h-3.5 w-3.5" /> Email
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 px-2.5 py-1">
                <Linkedin className="h-3.5 w-3.5" /> LinkedIn
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 px-2.5 py-1">
                <kbd className="font-sans">⌘ Enter</kbd> to send
              </span>
            </div>
          </div>
        ) : threadLoading && !thread ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border/60 px-6 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="-ml-2 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted md:hidden"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <LeadInitials
                  name={displayName}
                  lead={thread?.lead || selectedSummary?.lead}
                  className="h-9 w-9 shrink-0 text-xs"
                />
                <div className="min-w-0">
                  <h3 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
                    {displayName}
                  </h3>
                  <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <ChannelIcon channel={activeChannel} />
                    <span className="truncate">
                      {[
                        displayEmail,
                        thread?.sequence_name ||
                          selectedSummary?.sequence_name,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {personLink ? (
                  <Link
                    href={personLink}
                    className="hidden items-center gap-0.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:inline-flex"
                  >
                    Lead <ArrowUpRight className="h-3 w-3" />
                  </Link>
                ) : null}
                {seqLink ? (
                  <Link
                    href={seqLink}
                    className="hidden items-center gap-0.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:inline-flex"
                  >
                    Campaign <ArrowUpRight className="h-3 w-3" />
                  </Link>
                ) : null}
                <span className="mx-1 hidden h-4 w-px bg-border lg:block" />
                {thread?.needs_attention ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={marking}
                    onClick={handleMarkHandled}
                    className="h-8 cursor-pointer gap-1.5 rounded-md border-border/80 px-3 text-xs font-medium shadow-none"
                  >
                    {marking ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    Mark handled
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 text-xs font-medium text-muted-foreground">
                    <Check className="h-3.5 w-3.5 text-emerald-600" /> Handled
                  </span>
                )}
              </div>
            </header>
            {(() => {
              // Reply agent decision, when the backend attaches one.
              const t = thread?.triage || (thread?.intent ? thread : null);
              if (!t || !(t.triage_id || t.id) || !workspaceId) return null;
              return (
                <ul className="border-b border-border/60 px-5">
                  <ReplyDecision
                    compact
                    workspaceId={workspaceId}
                    id={t.triage_id || t.id}
                    name="Agent"
                    intent={t.intent || ""}
                    summary={t.summary || ""}
                    action={t.action || "none"}
                    draft={t.draft}
                    meetingAt={t.meeting_at}
                    meetingLink={t.meeting_link}
                    sentBody={t.sent_body}
                    onChanged={() => {
                      mutateThread?.();
                    }}
                  />
                </ul>
              );
            })()}

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
              <div className="mx-auto flex max-w-3xl flex-col gap-5">
                {(thread?.messages || []).length === 0 ? (
                  <p className="py-10 text-center text-xs text-muted-foreground">
                    No messages in this thread yet.
                  </p>
                ) : (
                  (thread?.messages || []).map((msg) => {
                    const isOutbound = msg.direction === "outbound";
                    return (
                      <div
                        key={msg.id}
                        className={cn(
                          "flex max-w-[78%] gap-2.5",
                          isOutbound ? "ml-auto flex-row-reverse" : "mr-auto",
                        )}
                      >
                        {!isOutbound ? (
                          <LeadInitials
                            name={displayName}
                            lead={thread?.lead || selectedSummary?.lead}
                            className="mt-5 h-7 w-7 shrink-0 text-[10px]"
                          />
                        ) : null}
                        <div
                          className={cn(
                            "flex min-w-0 flex-col gap-1.5",
                            isOutbound ? "items-end" : "items-start",
                          )}
                        >
                        <span className="px-1 text-[11px] text-muted-foreground">
                          {isOutbound ? "You" : displayName.split(" ")[0]}
                          <span className="mx-1.5 opacity-50">·</span>
                          {formatMessageTime(msg.timestamp)}
                        </span>
                        <div
                          className={cn(
                            "rounded-2xl px-4 py-3",
                            isOutbound
                              ? "rounded-br-md bg-primary text-primary-foreground"
                              : "rounded-bl-md border border-border/60 bg-muted/60 text-foreground",
                          )}
                        >
                          {msg.subject ? (
                            <p className="mb-1.5 text-[13px] font-semibold">
                              {msg.subject}
                            </p>
                          ) : null}
                          <MessageBody
                            text={msg.body_text || msg.snippet || ""}
                            isOutbound={isOutbound}
                          />
                        </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="shrink-0 px-6 pb-5 pt-2">
              <div className="mx-auto max-w-3xl rounded-xl border border-border/80 bg-background shadow-sm transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
                <Textarea
                  placeholder={`Reply to ${displayName}…`}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={handleKeyDown}
                  rows={3}
                  className="w-full resize-none border-0 bg-transparent px-4 pt-3 text-sm shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-0 focus-visible:ring-offset-0"
                />
                <div className="flex items-center justify-between px-3 pb-3 pl-4">
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground/80">
                    <ChannelIcon channel={activeChannel} className="h-3.5 w-3.5" />
                    {activeChannel === "linkedin" ? "Replying on LinkedIn" : "Replying by email"}
                    <span className="opacity-50">·</span>
                    ⌘ Enter to send
                  </span>
                  <Button
                    size="sm"
                    onClick={handleSend}
                    disabled={!draft.trim() || sending}
                    className="h-8 cursor-pointer gap-1.5 rounded-lg px-3.5 text-xs font-semibold shadow-none disabled:opacity-40"
                  >
                    {sending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    {sending ? "Sending" : "Send"}
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
