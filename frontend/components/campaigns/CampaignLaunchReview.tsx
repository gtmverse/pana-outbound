// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  Loader2,
  Mail,
  MessageSquare,
  Rocket,
  Search,
  Send,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";

import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { SendersCard } from "@/components/linkedin-campaigns/LinkedInSequenceFlowCanvas";
import { cn } from "@/lib/utils";

const ACTIONS = {
  send_email: { title: "Email", icon: Mail, tone: "bg-blue-50 text-blue-600 dark:bg-blue-950/50" },
  email: { title: "Email", icon: Mail, tone: "bg-blue-50 text-blue-600 dark:bg-blue-950/50" },
  check_connection: { title: "If in LinkedIn network (1st)", icon: GitBranch, tone: "bg-teal-50 text-teal-600 dark:bg-teal-950/50" },
  connection_request: { title: "Invitation", icon: UserPlus, tone: "bg-violet-50 text-violet-600 dark:bg-violet-950/50" },
  invite: { title: "Invitation", icon: UserPlus, tone: "bg-violet-50 text-violet-600 dark:bg-violet-950/50" },
  direct_message: { title: "Chat message", icon: MessageSquare, tone: "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50" },
  message: { title: "Chat message", icon: MessageSquare, tone: "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50" },
  inmail: { title: "InMail", icon: Mail, tone: "bg-amber-50 text-amber-600 dark:bg-amber-950/50" },
};
const actionMeta = (type) => ACTIONS[type] || { title: "Step", icon: UserCheck, tone: "bg-slate-100 text-slate-600 dark:bg-slate-800" };

const SAMPLE_LEAD = { id: "sample", first_name: "Alex", last_name: "Morgan", company_name: "Acme Inc", job_title: "Head of Marketing", email: "alex@acme.com" };
const PREVIEW_LIMIT = 50;

function leadName(lead) {
  return lead.display_name || [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email || "Lead";
}

function initials(name) {
  return (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

/** The step text exactly as this lead would receive it. */
function personalise(text, lead) {
  const first = lead.first_name || leadName(lead).split(/\s+/)[0] || "";
  const vars = {
    FIRST_NAME: first,
    "First Name": first,
    COMPANY: lead.company_name,
    Company: lead.company_name,
    TITLE: lead.job_title,
    EMAIL: lead.email,
  };
  return String(text || "")
    .replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, key) => vars[key] || m)
    .replace(/\[([A-Z_]+)\]/g, (m, key) => vars[key] || m);
}

function delayLabel(step) {
  const d = Number(step.delay_days ?? step.days ?? 0);
  const h = Number(step.delay_hours ?? step.hours ?? 0);
  const m = Number(step.delay_minutes ?? step.minutes ?? 0);
  const parts = [];
  if (d > 0) parts.push(`${d} ${d === 1 ? "day" : "days"}`);
  if (h > 0) parts.push(`${h} ${h === 1 ? "hour" : "hours"}`);
  if (m > 0) parts.push(`${m} min`);
  return parts.join(" ");
}

function PreviewCard({ step, idx, lead, error }) {
  const meta = actionMeta(step.action_type);
  const Icon = meta.icon;
  const wait = delayLabel(step);
  const isEmail = step.action_type === "send_email" || step.action_type === "email" || step.channel === "email";
  const body = step.action_type === "check_connection" ? "" : personalise(step.message_text, lead);
  return (
    <div
      className={cn(
        "w-full max-w-[440px] overflow-hidden rounded-xl border bg-white shadow-sm dark:bg-card",
        error ? "border-rose-300 dark:border-rose-900" : "border-slate-200 dark:border-slate-800"
      )}
    >
      <div className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
        {wait ? (
          <>
            Wait for <span className="font-semibold text-orange-600">{wait}</span>
          </>
        ) : (
          <span className="font-semibold text-orange-600">Send immediately</span>
        )}
      </div>
      <div className="flex items-center gap-2.5 px-4 py-2.5">
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", meta.tone)}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="flex-1 text-[13px] font-semibold text-foreground">
          <span className="font-normal text-slate-400">{idx + 1}.</span> {meta.title}
        </span>
        {error ? <AlertCircle className="h-4 w-4 text-rose-500" /> : <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
      </div>
      {error && <p className="px-4 pb-2 text-[11px] text-rose-600">{error}</p>}
      {(body || (isEmail && step.subject)) && (
        <div className="space-y-1.5 border-t border-slate-100 px-4 py-3 dark:border-slate-800">
          {isEmail && step.subject && (
            <div className="text-xs">
              <span className="text-muted-foreground">Subject: </span>
              <span className="font-medium text-foreground">{personalise(step.subject, lead)}</span>
            </div>
          )}
          {body && <p className="line-clamp-6 whitespace-pre-wrap text-xs leading-relaxed text-foreground/85">{body}</p>}
        </div>
      )}
    </div>
  );
}

/**
 * Final wizard step, lemlist-style: what still blocks launch, who is about to be
 * launched, and the sequence exactly as the selected lead will receive it.
 */
export function CampaignLaunchReview({
  workspaceId,
  campaignName,
  steps = [],
  validate,
  leadIds = [],
  audienceFromView = false,
  checks = [],
  senders,
  mailboxes,
  schedule,
  onEditSenders,
  onBack,
  onSaveDraft,
  onLaunch,
  saving,
  launching,
}) {
  const previewIds = leadIds.slice(0, PREVIEW_LIMIT);
  const { data: leads, isLoading } = useSWR(
    workspaceId && previewIds.length ? ["launch-review-leads", workspaceId, previewIds.join(",")] : null,
    () =>
      Promise.all(
        previewIds.map((id) => apiClient.get(`/v1/${workspaceId}/leads/${id}/`, { silent403: true }).catch(() => null))
      ).then((rows) => rows.filter(Boolean))
  );
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(null);

  const list = leads || [];
  const q = query.trim().toLowerCase();
  const visible = list.filter((l) => !q || `${leadName(l)} ${l.email} ${l.company_name}`.toLowerCase().includes(q));
  const lead = visible.find((l) => String(l.id) === String(selectedId)) || visible[0] || SAMPLE_LEAD;
  const usingSample = lead === SAMPLE_LEAD;

  const stepErrors = useMemo(
    () => steps.map((s, i) => (validate ? validate(s, i, steps) : { isValid: true, errors: [] })),
    [steps, validate]
  );
  const blocking = checks.filter((c) => !c.ok && c.blocking !== false);

  return (
    <div className="space-y-4">
      {/* Readiness */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-card">
        <span className="mr-1 text-sm font-semibold text-foreground">{campaignName || "Untitled campaign"}</span>
        {checks.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={c.ok ? undefined : c.onFix}
            disabled={c.ok || !c.onFix}
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium",
              c.ok
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                : "bg-rose-50 text-rose-700 enabled:cursor-pointer enabled:hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300"
            )}
            title={c.ok ? undefined : "Fix this"}
          >
            {c.ok ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
            {c.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={onBack} className="rounded-lg text-xs">
            ← Back
          </Button>
          <Button size="sm" variant="outline" onClick={onSaveDraft} disabled={saving || launching} className="rounded-lg text-xs">
            Save as draft
          </Button>
          <Button
            size="sm"
            onClick={onLaunch}
            disabled={saving || launching || blocking.length > 0}
            title={blocking.length ? `Fix first: ${blocking.map((c) => c.label).join(", ")}` : undefined}
            className="gap-1.5 rounded-lg bg-orange-500 px-4 text-xs font-semibold text-white hover:bg-orange-600"
          >
            {launching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
            Launch campaign
          </Button>
        </div>
      </div>

      <div className="grid h-[calc(100vh-300px)] min-h-[480px] overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-card md:grid-cols-[340px_1fr]">
        {/* Leads about to be launched */}
        <div className="flex min-h-0 flex-col border-b border-slate-200 dark:border-slate-800 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between px-4 pb-2 pt-3">
            <span className="text-[13px] font-semibold text-foreground">To launch</span>
            <span className="rounded-md bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">{leadIds.length}</span>
          </div>
          {leadIds.length > 0 && (
            <div className="px-3 pb-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search leads"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-xs focus:border-orange-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
          )}
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
            {isLoading && (
              <div className="flex justify-center py-10">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            )}
            {!isLoading && leadIds.length === 0 && (
              <div className="flex flex-col items-center px-4 py-10 text-center">
                <Users className="mb-2 h-5 w-5 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">
                  {audienceFromView
                    ? "Leads join from your contacts view when you launch. The preview uses a sample lead."
                    : "No leads added yet. Add them in Leads, or launch now and add them later."}
                </p>
              </div>
            )}
            {visible.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setSelectedId(l.id)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors cursor-pointer",
                  String(lead.id) === String(l.id)
                    ? "border-orange-300 bg-orange-50/50 dark:border-orange-900 dark:bg-orange-950/20"
                    : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/50"
                )}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {initials(leadName(l))}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-foreground">{leadName(l)}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{l.email || l.company_name}</span>
                </span>
              </button>
            ))}
            {leadIds.length > PREVIEW_LIMIT && (
              <p className="pt-1 text-center text-[11px] text-muted-foreground">
                Showing the first {PREVIEW_LIMIT} of {leadIds.length}
              </p>
            )}
          </div>
        </div>

        {/* Sequence as this lead receives it */}
        <div
          className="min-h-0 overflow-y-auto bg-slate-50/60 dark:bg-slate-950/40"
          style={{ backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)", backgroundSize: "20px 20px" }}
        >
          <div className="flex flex-col items-center px-6 py-6">
            <div className="mb-3 flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] text-muted-foreground shadow-sm dark:bg-card">
              <Send className="h-3 w-3" />
              Preview for <span className="font-medium text-foreground">{leadName(lead)}</span>
              {usingSample && " (sample)"}
            </div>
            <SendersCard senders={senders} mailboxes={mailboxes} schedule={schedule} onEdit={onEditSenders} />
            {steps.length === 0 ? (
              <p className="mt-6 text-sm text-muted-foreground">No steps yet. Add them in Sequence.</p>
            ) : (
              steps.map((step, i) => (
                <div key={step.id || i} className="flex w-full flex-col items-center">
                  <div className="h-5 w-px bg-slate-300 dark:bg-slate-700" />
                  <PreviewCard step={step} idx={i} lead={lead} error={stepErrors[i]?.isValid ? null : stepErrors[i]?.errors?.[0]} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
