// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Reply,
  Search,
  Send,
  UserCheck,
  UserPlus,
} from "lucide-react";

import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";

const ACTIONS = {
  send_email: { title: "Email", icon: Mail, tone: "bg-blue-50 text-blue-600 dark:bg-blue-950/50" },
  email: { title: "Email", icon: Mail, tone: "bg-blue-50 text-blue-600 dark:bg-blue-950/50" },
  check_connection: { title: "Check connection", icon: UserCheck, tone: "bg-teal-50 text-teal-600 dark:bg-teal-950/50" },
  connection_request: { title: "Invitation", icon: UserPlus, tone: "bg-violet-50 text-violet-600 dark:bg-violet-950/50" },
  invite: { title: "Invitation", icon: UserPlus, tone: "bg-violet-50 text-violet-600 dark:bg-violet-950/50" },
  direct_message: { title: "Chat message", icon: MessageSquare, tone: "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50" },
  message: { title: "Chat message", icon: MessageSquare, tone: "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50" },
  inmail: { title: "InMail", icon: Mail, tone: "bg-amber-50 text-amber-600 dark:bg-amber-950/50" },
  whatsapp: { title: "WhatsApp message", icon: MessageCircle, tone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50" },
};
// `title` on a step (e.g. a WhatsApp template name) wins over the generic action label
const actionMeta = (type, title) => {
  const base = ACTIONS[type] || { title: "Step", icon: Send, tone: "bg-slate-100 text-slate-600 dark:bg-slate-800" };
  return title ? { ...base, title } : base;
};

const IN_PROGRESS = [
  "pending",
  "queued",
  "active",
  "running",
  "waiting",
  "waiting_for_condition",
  "connected",
  "connection_sent",
  "message_sent",
];
const LEAD_STATUS = {
  pending: { label: "Ready to send", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  queued: { label: "Ready to send", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  completed: { label: "Finished", tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" },
  replied: { label: "Replied", tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" },
  failed: { label: "Failed", tone: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300" },
  bounced: { label: "Bounced", tone: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300" },
  expired: { label: "Expired", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  cancelled: { label: "Cancelled", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  paused: { label: "Paused", tone: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300" },
  stopped: { label: "Stopped", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  unsubscribed: { label: "Unsubscribed", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  skipped: { label: "Skipped", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  removed: { label: "Removed", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
};
const leadStatus = (status) =>
  LEAD_STATUS[status] ||
  (IN_PROGRESS.includes(status)
    ? { label: "In progress", tone: "bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300" }
    : { label: status || "Unknown", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" });

const LOG_STATUS = {
  sent: { label: "Completed", icon: CheckCircle2, tone: "text-emerald-600" },
  done: { label: "Done", icon: CheckCircle2, tone: "text-emerald-600" },
  bounced: { label: "Bounced", icon: AlertCircle, tone: "text-rose-600" },
  failed: { label: "Failed", icon: AlertCircle, tone: "text-rose-600" },
  skipped: { label: "Skipped", icon: Clock, tone: "text-slate-500" },
  queued: { label: "Pending", icon: Loader2, tone: "text-amber-600" },
};

function when(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function initials(name) {
  return (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

export function htmlToText(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
}

/** Fill a step template with this lead's details, as the recipient saw it. */
function personalise(text, lead) {
  const first = (lead.lead_name || "").split(/\s+/)[0] || "";
  const vars = {
    FIRST_NAME: first,
    "First Name": first,
    COMPANY: lead.lead_company,
    Company: lead.lead_company,
    TITLE: lead.lead_title,
    EMAIL: lead.lead_email,
  };
  return String(text || "")
    .replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, key) => vars[key] || m)
    .replace(/\[([A-Z_]+)\]/g, (m, key) => vars[key] || m);
}

function TimelineCard({ meta, status, date, body, highlight, notes = [] }) {
  const Icon = meta.icon;
  const StatusIcon = status?.icon;
  return (
    <div
      className={cn(
        "w-full max-w-[420px] rounded-xl border bg-white shadow-sm dark:bg-card",
        highlight ? "border-orange-300 ring-2 ring-orange-100 dark:ring-orange-950/60" : "border-slate-200 dark:border-slate-800"
      )}
    >
      <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", meta.tone)}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="flex-1 text-[13px] font-semibold text-foreground">{meta.title}</span>
        {status && (
          <span className={cn("flex items-center gap-1 text-[11px] font-medium", status.tone)}>
            <StatusIcon className={cn("h-3.5 w-3.5", status.label === "Pending" && "animate-spin")} />
            {status.label}
          </span>
        )}
      </div>
      {(date || body || notes.length > 0) && (
        <div className="space-y-1.5 px-4 py-3">
          {date && <div className="text-[11px] text-muted-foreground">{date}</div>}
          {notes.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {notes.map((n) => (
                <span key={n} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {n}
                </span>
              ))}
            </div>
          )}
          {body && <p className="line-clamp-6 whitespace-pre-wrap text-xs leading-relaxed text-foreground/85">{body}</p>}
        </div>
      )}
    </div>
  );
}

function LeadTimeline({ lead, stepsByOrder }) {
  const logs = [...(lead.logs || [])].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const replies = (lead.messages || []).filter((m) => m.direction === "inbound" || m.direction === "incoming");
  const loggedOrders = new Set(logs.map((l) => l.step_order));
  const inProgress = IN_PROGRESS.includes(lead.status);
  const upcoming =
    inProgress && lead.current_step_order != null && !loggedOrders.has(lead.current_step_order)
      ? stepsByOrder.get(lead.current_step_order) || { action_type: lead.current_step_action }
      : null;

  const items = [];
  logs.forEach((log) => {
    const step = stepsByOrder.get(log.step_order);
    items.push(
      <TimelineCard
        key={log.id}
        meta={actionMeta(log.action_type || step?.action_type, step?.title)}
        status={LOG_STATUS[log.status] || LOG_STATUS.queued}
        date={when(log.sent_at || log.created_at)}
        notes={log.notes}
        body={log.error_message || log.body || (step?.message_text ? personalise(step.message_text, lead) : "")}
      />
    );
  });
  replies.forEach((msg) =>
    items.push(
      <TimelineCard
        key={msg.id}
        meta={{ title: "Reply received", icon: Reply, tone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50" }}
        date={when(msg.timestamp)}
        body={msg.message_text}
      />
    )
  );
  if (upcoming) {
    items.push(
      <TimelineCard
        key="upcoming"
        highlight
        meta={actionMeta(upcoming.action_type, upcoming.title)}
        status={{ label: "Up next", icon: Clock, tone: "text-orange-600" }}
        date={lead.next_send_at ? `Scheduled for ${when(lead.next_send_at)}` : "Waiting for the send window"}
        body={lead.upcoming_body || (upcoming.message_text ? personalise(upcoming.message_text, lead) : "")}
      />
    );
  }
  if (!inProgress) {
    const s = leadStatus(lead.status);
    items.push(
      <div key="end" className={cn("flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium", s.tone)}>
        <Flag className="h-3.5 w-3.5" /> {s.label}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center px-6 py-6">
      <div className="mb-1 flex flex-col items-center text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-orange-100 text-sm font-bold text-orange-700">
          {initials(lead.lead_name)}
        </span>
        <div className="mt-2 text-sm font-semibold text-foreground">{lead.lead_name}</div>
        <div className="text-xs text-muted-foreground">
          {[lead.lead_title, lead.lead_company].filter(Boolean).join(" · ") || lead.lead_email}
        </div>
        <div className="mt-1 text-[11px] text-muted-foreground">Enrolled {when(lead.enrolled_at)}</div>
      </div>
      {items.length === 0 ? (
        <p className="mt-8 text-sm text-muted-foreground">Nothing sent yet. The first step goes out in the next send window.</p>
      ) : (
        items.map((node, i) => (
          <div key={i} className="flex w-full flex-col items-center">
            <div className="h-5 w-px bg-slate-300 dark:bg-slate-700" />
            {node}
          </div>
        ))
      )}
    </div>
  );
}

/*
 * Data sources: each returns leads shaped like the LinkedIn history endpoint
 * ({ lead_name, status, current_step_order, next_send_at, logs: [{ step_order, status, sent_at, notes }] }).
 */
export function linkedinLaunchSource(workspaceId, sequenceId) {
  return {
    key: `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/history/`,
    load: () => apiClient.get(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/history/`).then((r) => r?.history || []),
  };
}

/** Email: enrollments plus the recent-sends log (opened / clicked / bounced per email). */
export function emailLaunchSource(workspaceId, sequenceId) {
  return {
    key: ["email-launch", workspaceId, sequenceId],
    load: async () => {
      const [enrollments, recent, upcoming] = await Promise.all([
        apiClient.getSequenceEnrollments(workspaceId, sequenceId, { limit: 100 }),
        apiClient.getSequenceSendActivity(workspaceId, sequenceId, { kind: "recent", limit: 100 }),
        apiClient.getSequenceSendActivity(workspaceId, sequenceId, { kind: "upcoming", limit: 100 }),
      ]);
      // Bodies come rendered by the server with the lead's own values, as the sender fills them.
      const upcomingByEnrollment = new Map((upcoming?.results || []).map((row) => [row.enrollment_id, row.body_html]));
      const sendsByLead = new Map();
      (recent?.results || []).forEach((row) => {
        const notes = [row.opened && "Opened", row.clicked && "Clicked"].filter(Boolean);
        const log = {
          id: row.log_id,
          step_order: row.step_order,
          action_type: "send_email",
          status: row.bounced ? "bounced" : "sent",
          sent_at: row.sent_at,
          created_at: row.sent_at,
          error_message: row.bounced ? `Bounced${row.bounce_type ? ` (${row.bounce_type})` : ""}` : "",
          body: row.body_html ? htmlToText(row.body_html) : "",
          notes,
        };
        sendsByLead.set(row.lead_id, [...(sendsByLead.get(row.lead_id) || []), log]);
      });
      return (enrollments?.results || []).map((e) => ({
        ...e,
        lead_id: e.lead,
        logs: sendsByLead.get(String(e.lead)) || [],
        upcoming_body: htmlToText(upcomingByEnrollment.get(String(e.id))),
      }));
    },
  };
}

/**
 * WhatsApp has no per-send log: steps before the lead's current one are shown as done,
 * the current one as up next.
 */
export function whatsappLaunchSource(workspaceId, campaignId) {
  return {
    key: ["whatsapp-launch", workspaceId, campaignId],
    load: async () => {
      const res = await apiClient.get(`/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/enrollments/`, {
        params: { page_size: 200 },
      });
      const rows = Array.isArray(res) ? res : res?.results || [];
      return rows.map((e) => {
        const reached = (e.current_step_order || 1) - (IN_PROGRESS.includes(e.status) ? 1 : 0);
        return {
          ...e,
          lead_name: [e.first_name, e.last_name].filter(Boolean).join(" ") || e.phone || e.email,
          lead_email: e.phone || e.email,
          logs: Array.from({ length: Math.max(0, reached) }, (_, i) => ({
            id: `${e.id}-${i + 1}`,
            step_order: i + 1,
            action_type: "whatsapp",
            status: "done",
            sent_at: i + 1 === reached ? e.last_sent_at : null,
            created_at: e.enrolled_at,
          })),
        };
      });
    },
  };
}

/** Per-lead progress after launch: who is where in the sequence, and what they received. */
export function CampaignLaunchView({ workspaceId, sequenceId, steps = [], source }: any) {
  const src = source || (workspaceId && sequenceId ? linkedinLaunchSource(workspaceId, sequenceId) : null);
  const { data: history, isLoading } = useSWR(src?.key ?? null, () => src.load(), { refreshInterval: 30000 });
  const data = history ? { history } : undefined;
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(null);

  const stepsByOrder = useMemo(() => new Map(steps.map((s) => [s.step_order, s])), [steps]);
  const leads = data?.history || [];
  const counts = {
    all: leads.length,
    progress: leads.filter((l) => IN_PROGRESS.includes(l.status)).length,
    finished: leads.filter((l) => !IN_PROGRESS.includes(l.status)).length,
  };
  const q = query.trim().toLowerCase();
  const visible = leads.filter(
    (l) =>
      (filter === "all" || (filter === "progress") === IN_PROGRESS.includes(l.status)) &&
      (!q || `${l.lead_name} ${l.lead_email} ${l.lead_company}`.toLowerCase().includes(q))
  );
  const selected = visible.find((l) => l.id === selectedId) || visible[0];

  if (isLoading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!leads.length) {
    return (
      <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-20 text-center dark:border-slate-800 dark:bg-card">
        <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-orange-50 dark:bg-orange-950/50">
          <Send className="h-5 w-5 text-orange-500" />
        </span>
        <p className="text-sm font-semibold text-foreground">No leads launched yet</p>
        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
          Add leads and launch the campaign. Each lead's progress through the sequence shows up here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid h-[calc(100vh-220px)] min-h-[520px] overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-card md:grid-cols-[360px_1fr]">
      <div className="flex min-h-0 flex-col border-b border-slate-200 dark:border-slate-800 md:border-b-0 md:border-r">
        <div className="flex gap-1 border-b border-slate-100 px-3 pt-2 dark:border-slate-800">
          {[
            { id: "all", label: "All" },
            { id: "progress", label: "In progress" },
            { id: "finished", label: "Finished" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={cn(
                "-mb-px border-b-2 px-2.5 pb-2 text-xs font-medium transition-colors cursor-pointer",
                filter === t.id ? "border-orange-500 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {t.label} <span className="tabular-nums text-muted-foreground">{counts[t.id]}</span>
            </button>
          ))}
        </div>
        <div className="relative px-3 py-2.5">
          <Search className="pointer-events-none absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search leads"
            className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-xs focus:border-orange-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
          {visible.map((lead) => {
            const s = leadStatus(lead.status);
            const step = stepsByOrder.get(lead.current_step_order);
            return (
              <button
                key={lead.id}
                type="button"
                onClick={() => setSelectedId(lead.id)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer",
                  selected?.id === lead.id
                    ? "border-orange-300 bg-orange-50/50 dark:border-orange-900 dark:bg-orange-950/20"
                    : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/50"
                )}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {initials(lead.lead_name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-foreground">{lead.lead_name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{lead.lead_email || lead.lead_company}</span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className={cn("rounded-md px-1.5 py-0.5 text-[10px] font-medium", s.tone)}>{s.label}</span>
                    {IN_PROGRESS.includes(lead.status) && lead.current_step_order != null && (
                      <span className="text-[10px] text-muted-foreground">
                        Step {lead.current_step_order}
                        {step ? ` · ${actionMeta(step.action_type, step.title).title}` : ""}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
          {visible.length === 0 && <p className="py-10 text-center text-xs text-muted-foreground">No leads match.</p>}
        </div>
      </div>

      <div
        className="min-h-0 overflow-y-auto bg-slate-50/60 dark:bg-slate-950/40"
        style={{ backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)", backgroundSize: "20px 20px" }}
      >
        {selected ? <LeadTimeline lead={selected} stepsByOrder={stepsByOrder} /> : null}
      </div>
    </div>
  );
}
