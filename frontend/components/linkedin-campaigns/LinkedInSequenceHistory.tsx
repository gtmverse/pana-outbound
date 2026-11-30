// @ts-nocheck
import { useState, useEffect } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Users,
  Search,
  ExternalLink,
  MessageSquare,
  CheckCircle2,
  Clock,
  AlertCircle,
  ChevronRight,
  History,
  Send,
  RotateCcw,
  Sparkles,
  ArrowUpRight,
  ArrowDownLeft,
  X,
  Loader2,
} from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function formatTimestamp(dt) {
  if (!dt) return "N/A";
  try {
    const d = new Date(dt);
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (_) {
    return String(dt);
  }
}

function formatErrorReason(msg) {
  if (!msg || typeof msg !== "string") return msg;
  const match = msg.match(/['"]message['"]\s*:\s*(['"])(.*?)\1/);
  if (match && match[2]) {
    return match[2];
  }
  return msg;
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

function StatusBadge({ status }) {
  switch (status) {
    case "replied":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          <MessageSquare className="h-3 w-3" /> Replied
        </span>
      );
    case "completed":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
          <CheckCircle2 className="h-3 w-3" /> Completed
        </span>
      );
    case "active":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800 animate-pulse">
          <Clock className="h-3 w-3" /> Active
        </span>
      );
    case "unsubscribed":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
          Unsubscribed
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
          <AlertCircle className="h-3 w-3" /> Failed
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
          {status}
        </span>
      );
  }
}

export function LinkedInSequenceHistory({ workspaceId, sequenceId, showSummaryCards = true }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedLeadId, setSelectedLeadId] = useState(null);
  const [messageInput, setMessageInput] = useState("");
  const [isSending, setIsSending] = useState(false);

  const { data, mutate, isLoading } = useSWR(
    workspaceId && sequenceId ? `seq-history-${workspaceId}-${sequenceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/history/`),
    { refreshInterval: 6000 },
  );

  const historyList = data?.history || [];
  const stats = data?.stats || { total_enrolled: 0, replied_count: 0, completed_count: 0 };

  const filteredHistory = historyList.filter((item) => {
    const matchesSearch =
      !search.trim() ||
      item.lead_name.toLowerCase().includes(search.toLowerCase()) ||
      item.lead_company.toLowerCase().includes(search.toLowerCase()) ||
      item.lead_email.toLowerCase().includes(search.toLowerCase()) ||
      item.lead_linkedin_url.toLowerCase().includes(search.toLowerCase());

    const matchesStatus = statusFilter === "all" || item.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  // Automatically select the first contact if none selected
  useEffect(() => {
    if (filteredHistory.length > 0 && !selectedLeadId) {
      setSelectedLeadId(filteredHistory[0].id);
    }
  }, [filteredHistory, selectedLeadId]);

  const activeContact = filteredHistory.find((item) => item.id === selectedLeadId) || filteredHistory[0] || null;

  const handleSendMessage = async () => {
    if (!messageInput.trim() || !activeContact || isSending) return;
    setIsSending(true);
    try {
      await apiClient.post(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/send-message/`, {
        lead_id: activeContact.lead_id,
        message_text: messageInput.trim(),
      });
      toast.success(`Message sent to ${activeContact.lead_name}!`);
      setMessageInput("");
      mutate();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || "Failed to send message";
      toast.error(typeof msg === "string" ? msg : "Failed to send message");
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in-50 duration-200">
      {/* HUD Cards. Hidden when the page above already shows these same totals. */}
      <div
        className={cn(
          "grid grid-cols-1 sm:grid-cols-3 gap-4",
          showSummaryCards ? "" : "hidden",
        )}
      >
        <div className="rounded-2xl border border-border bg-card p-4 space-y-1 shadow-2xs hover:shadow-xs transition-shadow">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-semibold">
            <span>Total Enrolled Leads</span>
            <Users className="h-4 w-4 text-slate-400" />
          </div>
          <p className="text-2xl font-extrabold text-foreground">{stats.total_enrolled}</p>
          <p className="text-[11px] text-muted-foreground">Enrolled in campaign sequence</p>
        </div>

        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 dark:bg-emerald-950/20 dark:border-emerald-900/60 p-4 space-y-1 shadow-2xs hover:shadow-xs transition-shadow">
          <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
            <span>Replies Received</span>
            <MessageSquare className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="flex items-baseline gap-2">
            <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">{stats.replied_count}</p>
            {stats.total_enrolled > 0 && (
              <span className="text-xs font-bold text-emerald-600">
                ({Math.round((stats.replied_count / stats.total_enrolled) * 100)}% Response Rate)
              </span>
            )}
          </div>
          <p className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80">Leads responded to outreach</p>
        </div>

        <div className="rounded-2xl border border-blue-200/80 bg-blue-50/40 dark:bg-blue-950/20 dark:border-blue-900/60 p-4 space-y-1 shadow-2xs hover:shadow-xs transition-shadow">
          <div className="flex items-center justify-between text-blue-700 dark:text-blue-400 text-xs font-semibold">
            <span>Flow Completed</span>
            <CheckCircle2 className="h-4 w-4 text-blue-600" />
          </div>
          <p className="text-2xl font-extrabold text-blue-700 dark:text-blue-300">{stats.completed_count}</p>
          <p className="text-[11px] text-blue-600/80 dark:text-blue-400/80">Finished sequence steps</p>
        </div>
      </div>

      {/* Search & Status Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3 shadow-2xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search contacts by name, email, or company..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-xs rounded-xl bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {["all", "replied", "active", "completed", "failed"].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={cn(
                "rounded-xl px-3 py-1 text-xs font-bold capitalize transition-all cursor-pointer border",
                statusFilter === st
                  ? "bg-orange-500 text-white border-orange-600 shadow-2xs"
                  : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300",
              )}
            >
              {st}
            </button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => mutate()}
            className="h-8 px-2 text-slate-400 hover:text-foreground cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* 2-COLUMN SPLIT-PANE LAYOUT (Matching Screenshot) */}
      {isLoading ? (
        <div className="py-20 text-center text-sm font-medium text-slate-400 animate-pulse">
          Loading contact connections & messages...
        </div>
      ) : filteredHistory.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-12 text-center text-slate-500 dark:border-slate-800 dark:bg-slate-900/20">
          <History className="h-8 w-8 mx-auto mb-2 text-slate-400" />
          <p className="font-semibold text-foreground">No campaign activity recorded yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Enrolled contacts and direct message timelines will appear here in real-time.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 h-[620px]">
          {/* LEFT PANEL: Contact List (Screenshot Style) */}
          <div className="md:col-span-5 rounded-2xl border border-border bg-card flex flex-col overflow-hidden shadow-2xs">
            <div className="p-3.5 border-b border-border bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                {filteredHistory.length} Connections / Leads
              </span>
              <span className="text-[10px] font-semibold text-muted-foreground">Select contact</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-border/60">
              {filteredHistory.map((item) => {
                const isSelected = activeContact?.id === item.id;
                const leadHeadline =
                  [item.lead_title, item.lead_company].filter(Boolean).join(" | ") || item.lead_email || "Lead Contact";

                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedLeadId(item.id)}
                    className={cn(
                      "flex items-center justify-between gap-3 p-3.5 cursor-pointer transition-all hover:bg-slate-50/80 dark:hover:bg-slate-900/60",
                      isSelected
                        ? "bg-orange-50/60 dark:bg-orange-950/20 border-l-4 border-l-orange-500 shadow-2xs"
                        : "bg-transparent",
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-400 to-amber-500 text-white font-bold text-sm shadow-2xs">
                        {getInitials(item.lead_name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-foreground text-sm truncate">{item.lead_name}</h4>
                          <StatusBadge status={item.status} />
                        </div>
                        <p className="text-xs text-muted-foreground truncate font-medium mt-0.5">
                          {leadHeadline}
                        </p>
                      </div>
                    </div>

                    <ChevronRight
                      className={cn(
                        "h-4 w-4 shrink-0 transition-transform",
                        isSelected ? "text-orange-500 translate-x-0.5" : "text-slate-300 dark:text-slate-700",
                      )}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT PANEL: Direct Messages & History Feed (Screenshot Style) */}
          {activeContact ? (
            <div className="md:col-span-7 rounded-2xl border border-border bg-card flex flex-col overflow-hidden shadow-2xs">
              {/* Active Contact Header Bar */}
              <div className="p-4 border-b border-border bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-400 to-amber-500 text-white font-bold text-sm shadow-2xs">
                    {getInitials(activeContact.lead_name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-foreground text-base truncate">{activeContact.lead_name}</h3>
                      {activeContact.lead_linkedin_url && (
                        <a
                          href={activeContact.lead_linkedin_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-slate-400 hover:text-orange-500 transition-colors"
                          title="View LinkedIn Profile"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground truncate font-medium">
                      {[activeContact.lead_title, activeContact.lead_company, activeContact.lead_email]
                        .filter(Boolean)
                        .join(" | ") || "LinkedIn Contact"}
                    </p>
                  </div>
                </div>

                <StatusBadge status={activeContact.status} />
              </div>

              {/* Message Thread Feed */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/30 dark:bg-slate-950/20">
                <p className="text-xs text-muted-foreground font-medium text-center bg-slate-100 dark:bg-slate-900 py-1.5 px-3 rounded-full w-fit mx-auto border border-slate-200 dark:border-slate-800">
                  {activeContact.messages?.length
                    ? `This sequence's LinkedIn conversation with ${activeContact.lead_name}. Replies are sent into this thread.`
                    : "Write a direct message. This will start a new LinkedIn conversation."}
                </p>

                {/* 1. Exact Messages Thread */}
                {activeContact.messages && activeContact.messages.length > 0 ? (
                  <div className="space-y-3">
                    {activeContact.messages.map((msg) => {
                      const isOutbound = msg.direction === "outbound";
                      return (
                        <div
                          key={msg.id}
                          className={cn(
                            "flex flex-col max-w-[85%] rounded-2xl p-4 text-xs space-y-1.5 shadow-2xs animate-in fade-in-50 duration-150",
                            isOutbound
                              ? "ml-auto bg-orange-500 text-white dark:bg-orange-600 rounded-tr-xs"
                              : "mr-auto bg-emerald-50 text-emerald-950 dark:bg-emerald-950/90 dark:text-emerald-100 border border-emerald-200 dark:border-emerald-800/80 rounded-tl-xs",
                          )}
                        >
                          <div className="flex items-center justify-between gap-4 text-[10px] opacity-90 font-semibold border-b border-black/10 dark:border-white/10 pb-1">
                            <span className="flex items-center gap-1 capitalize">
                              {isOutbound ? (
                                <>
                                  <ArrowUpRight className="h-3 w-3" /> Sent ({msg.action_type.replace("_", " ")})
                                </>
                              ) : (
                                <>
                                  <ArrowDownLeft className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> Received Reply from {activeContact.lead_name}
                                </>
                              )}
                            </span>
                            <span>{formatTimestamp(msg.timestamp)}</span>
                          </div>

                          <p className="whitespace-pre-wrap leading-relaxed font-medium text-sm">
                            {msg.message_text || <span className="italic opacity-80">(No text content)</span>}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-6 text-slate-400 text-xs italic">
                    No message history captured for {activeContact.lead_name} yet.
                  </div>
                )}

                {/* 2. Step Execution Timeline */}
                {activeContact.logs && activeContact.logs.length > 0 && (
                  <div className="pt-3 border-t border-border">
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2.5">
                      Execution Events Timeline
                    </p>
                    <div className="relative pl-6 space-y-3 border-l-2 border-slate-200 dark:border-slate-800 ml-2">
                      {activeContact.logs.map((log, lidx) => {
                        const isReplied = Boolean(log.replied_at);
                        return (
                          <div key={log.id || lidx} className="relative">
                            <div
                              className={cn(
                                "absolute -left-[31px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border bg-white dark:bg-card shadow-2xs",
                                isReplied
                                  ? "border-emerald-500 text-emerald-600"
                                  : log.status === "sent"
                                  ? "border-blue-500 text-blue-600"
                                  : log.status === "failed"
                                  ? "border-rose-500 text-rose-600"
                                  : "border-slate-300 text-slate-400",
                              )}
                            >
                              {isReplied ? (
                                <MessageSquare className="h-2.5 w-2.5 fill-current" />
                              ) : (
                                <Send className="h-2.5 w-2.5" />
                              )}
                            </div>

                            <div className="space-y-0.5 text-xs">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-foreground capitalize">
                                  {log.action_type ? log.action_type.replace("_", " ") : "Action Executed"}
                                </span>
                                <span
                                  className={cn(
                                    "px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase border",
                                    log.status === "sent"
                                      ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300"
                                      : log.status === "failed"
                                      ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950 dark:text-rose-300"
                                      : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400",
                                  )}
                                >
                                  {log.status}
                                </span>
                                <span className="text-[10px] text-muted-foreground ml-auto">
                                  {formatTimestamp(log.sent_at || log.created_at)}
                                </span>
                              </div>

                              {log.error_message && (
                                <p className="text-[11px] text-rose-600 bg-rose-50 dark:bg-rose-950/40 p-2 rounded-lg border border-rose-200 font-mono">
                                  {formatErrorReason(log.error_message)}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Message Composer (Matching Screenshot) */}
              <div className="p-4 border-t border-border bg-card space-y-3">
                <div className="relative rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-3 focus-within:ring-2 focus-within:ring-orange-500/20 focus-within:border-orange-500 transition-all">
                  <Textarea
                    placeholder={`Message ${activeContact.lead_name}...`}
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    rows={3}
                    className="w-full resize-none border-0 bg-transparent p-0 text-xs focus-visible:ring-0 focus-visible:ring-offset-0 placeholder:text-slate-400"
                  />
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-800/60 text-[11px] text-slate-400 font-medium">
                    <span>{messageInput.length} characters • ⌘+Enter to send</span>
                    <Button
                      size="sm"
                      onClick={handleSendMessage}
                      disabled={!messageInput.trim() || isSending}
                      className="bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl h-8 px-4 shadow-xs gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isSending ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Sending...
                        </>
                      ) : (
                        <>
                          <Send className="h-3.5 w-3.5" /> Send message
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="md:col-span-7 rounded-2xl border border-border bg-card p-12 text-center text-slate-400 flex flex-col items-center justify-center">
              <Users className="h-10 w-10 text-slate-300 mb-2" />
              <p className="font-semibold text-foreground">Select a contact to view conversation history</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
