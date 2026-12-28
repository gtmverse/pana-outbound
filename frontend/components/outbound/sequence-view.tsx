"use client";

/**
 * A segment's email sequence as a flow: each step with how it's doing, the
 * selected step's words, what sends next, plus the builder and the inbox
 * preview. Shown on the sequence page and inside the segment page.
 */

import { forwardRef, useImperativeHandle, useMemo, useState, type ReactNode } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Clock, Eye, ListOrdered, PenLine } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";
import { ACTIONS, SequenceEditor, StepIcon } from "@/components/outbound/sequence-editor";
import { EmailPreviewDialog, MergeText, SAMPLE_PEOPLE, plainBody } from "@/components/outbound/email-preview";
import { plural, stateOf } from "@/components/outbound/sequence-ui";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { errorMessage, outbound, type Campaign, type ChannelStep } from "@/lib/outbound";
import { mk, needsCopy, planProblems, renderSample, withDays } from "@/lib/sequencePlan";

export type StepStats = {
  step_order: number;
  sent: number;
  opened: number;
  replied: number;
  bounced: number;
  unsubscribed?: number;
  waiting: number;
  next_send_at: string | null;
  open_rate: number;
};
export type SendRow = { lead_name: string | null; lead_email: string | null; step_order: number | null; subject: string | null; sent_at?: string | null; next_send_at?: string | null; opened?: boolean; bounced?: boolean; unsubscribed?: boolean };
export type SequenceAnalytics = {
  funnel?: { enrolled?: number; in_sequence?: number; active?: number; completed?: number };
  enrollments?: { total?: number; replied?: number; bounced?: number; unsubscribed?: number };
  sends?: { sent?: number; opened?: number; open_rate?: number; bounce_rate?: number; unsubscribed?: number; unsubscribe_rate?: number };
  steps?: StepStats[];
  upcoming?: SendRow[];
  recently_sent?: SendRow[];
};

export function when(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const days = Math.round((d.getTime() - Date.now()) / 86400000);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days === 0) return `today ${time}`;
  if (days === 1) return `tomorrow ${time}`;
  if (days === -1) return `yesterday ${time}`;
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 1000) / 10 : 0);

/** One step's numbers. Email steps only; LinkedIn runs in its own sequence. */
function stepMetrics(stats?: StepStats): [string, string][] {
  const sent = stats?.sent ?? 0;
  return [
    ["Sent", sent.toLocaleString()],
    ["Opened", `${pct(stats?.opened ?? 0, sent)}%`],
    ["Replied", (stats?.replied ?? 0).toLocaleString()],
    ["Unsubscribed", (stats?.unsubscribed ?? 0).toLocaleString()],
    ["Bounced", (stats?.bounced ?? 0).toLocaleString()],
  ];
}

/** The sequence as the builder draws it: one node per step, with how it's doing. */
export function SequenceCanvas({
  steps,
  statsFor,
  selected,
  onSelect,
  maxSent,
  mailboxLabel,
}: {
  steps: ChannelStep[];
  statsFor: (i: number) => StepStats | undefined;
  selected: number;
  onSelect: (i: number) => void;
  maxSent: number;
  mailboxLabel: string;
}) {
  const timed = withDays(steps);
  const usesLi = steps.some((s) => s.channel === "linkedin");
  return (
    <div className="flex min-h-[420px] flex-col items-center rounded-[24px] border border-black/[0.06] bg-[#f5f6f2] px-4 py-6 [background-image:radial-gradient(#d9dccf_1px,transparent_1px)] [background-size:18px_18px] dark:border-white/[0.08] dark:bg-background">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1 text-[11px] font-medium text-gray-700 dark:border-border dark:bg-card">
        <ListOrdered className="h-3 w-3" /> {steps.length} steps · {usesLi ? "email & LinkedIn" : "email"} · Mon–Fri, 9–5
      </span>
      <span className="mt-1 text-[11px] text-gray-500">From {mailboxLabel}</span>
      {timed.map((s, i) => {
        const stats = s.channel === "email" ? statsFor(i) : undefined;
        const sent = stats?.sent ?? 0;
        const on = i === selected;
        const text = s.action === "email" ? s.subject : s.action === "view_profile" ? "Visits their profile" : s.text || "No note";
        return (
          <div key={i} className="flex flex-col items-center">
            <span className="h-5 w-px bg-gray-300 dark:bg-border" />
            <button type="button" onClick={() => onSelect(i)} aria-pressed={on}
              className={cn("w-[320px] rounded-2xl border p-1.5 text-left transition", on ? "border-[#9bc53d] bg-[#eef8d0] ring-1 ring-[#c8f04a]" : "border-gray-200 bg-gray-50 hover:border-gray-300 dark:border-border dark:bg-background/40")}>
              <p className="flex items-center gap-1.5 px-2 pb-1.5 pt-0.5 text-[11px] text-gray-500">
                <Clock className="h-3 w-3" />
                {i === 0 && !s.wait_days ? "Send right away" : s.wait_days ? `Wait ${s.wait_days} day${s.wait_days === 1 ? "" : "s"}` : "Same day"}
                <span className="ml-auto font-mono text-[10px] text-gray-400">D{s.day}</span>
              </p>
              <span className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5 shadow-sm dark:border-border dark:bg-card">
                <StepIcon action={s.action} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-gray-950 dark:text-foreground">{i + 1}. {ACTIONS[s.action].label}</span>
                  <span className="block truncate text-[11px] text-gray-500">{renderSample(text ?? "")}</span>
                </span>
              </span>
              {s.channel === "email" ? (
                <span className="mt-1.5 block px-2 pb-1">
                  <span className="flex items-center justify-between text-[11px] tabular-nums text-gray-500">
                    <span><b className="font-semibold text-gray-900 dark:text-foreground">{sent}</b> sent</span>
                    <span><b className="font-semibold text-gray-900 dark:text-foreground">{pct(stats?.opened ?? 0, sent)}%</b> opened</span>
                    <span><b className="font-semibold text-gray-900 dark:text-foreground">{stats?.replied ?? 0}</b> replied</span>
                    {stats?.waiting ? <span className="text-amber-700">{stats.waiting} waiting</span> : null}
                  </span>
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white dark:bg-muted">
                    <span className="block h-1 rounded-full bg-gradient-to-r from-[#3f8f43] to-[#8fcf4f]" style={{ width: `${maxSent ? Math.max(3, (sent / maxSent) * 100) : 0}%` }} />
                  </span>
                </span>
              ) : (
                <span className="mt-1.5 block px-2 pb-1 text-[11px] text-gray-400">Runs on LinkedIn</span>
              )}
            </button>
          </div>
        );
      })}
      <span className="h-5 w-px bg-gray-300 dark:bg-border" />
      <span className="rounded-full border border-dashed border-gray-300 bg-white/70 px-3 py-1 text-[11px] text-gray-500 dark:border-border dark:bg-card">A reply stops the rest</span>
    </div>
  );
}

/** The selected step: what it says and how it's doing. */
export function StepDetail({ step, index, stats, onEdit, onPreview, canEdit, fromName }: { step?: ChannelStep & { day: number }; index: number; stats?: StepStats; onEdit: () => void; onPreview: () => void; canEdit: boolean; fromName: string }) {
  const [example, setExample] = useState(true);
  if (!step) return null;
  const sample = SAMPLE_PEOPLE[0];
  const values = example
    ? { first_name: sample.first_name, lead_first_name: sample.first_name, company: sample.company, lead_company: sample.company, job_title: sample.title, lead_title: sample.title, sender_name: fromName }
    : undefined;
  return (
    <div className="rounded-[24px] border border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-5 py-3.5 dark:border-border">
        <p className="flex items-center gap-2 text-sm font-semibold text-gray-950 dark:text-foreground">
          <StepIcon action={step.action} size="sm" /> Step {index + 1} · {ACTIONS[step.action].label}
          <span className="font-mono text-[10px] font-normal text-gray-400">D{step.day}</span>
        </p>
        <div className="flex items-center gap-1.5">
          {step.channel === "email" ? (
            <button type="button" onClick={onPreview} className="inline-flex h-7 items-center gap-1 rounded-lg bg-gray-950 px-2.5 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
              <Eye className="h-3 w-3" /> Preview
            </button>
          ) : null}
          {canEdit ? (
            <button type="button" onClick={onEdit} className="inline-flex h-7 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium hover:bg-gray-50 dark:border-border dark:bg-card">
              <PenLine className="h-3 w-3" /> Edit
            </button>
          ) : null}
        </div>
      </div>
      {step.channel === "email" ? (
        <dl className="grid grid-cols-5 gap-2 border-b border-gray-100 px-5 py-3 dark:border-border">
          {stepMetrics(stats).map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dd className="text-lg font-semibold tabular-nums text-gray-950 dark:text-foreground">{v}</dd>
              <dt className="truncate text-[10px] uppercase tracking-[0.06em] text-gray-400" title={k}>{k}</dt>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="px-5 py-4">
        {step.channel === "email" ? (
          <>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex rounded-full bg-gray-100 p-0.5 text-[11px] font-medium dark:bg-muted">
                {([[true, `As ${sample.first_name} sees it`], [false, "With fields"]] as const).map(([v, l]) => (
                  <button key={l} type="button" onClick={() => setExample(v)}
                    className={cn("h-6 rounded-full px-2.5", example === v ? "bg-white text-gray-950 shadow-sm dark:bg-card dark:text-foreground" : "text-gray-500")}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
            {/* A small email card: subject line, then the message. */}
            <div className="overflow-hidden rounded-xl ring-1 ring-gray-200 dark:ring-border">
              <div className="border-b border-gray-100 bg-gray-50/70 px-3.5 py-2.5 dark:border-border dark:bg-background/40">
                <p className="text-[11px] text-gray-500">
                  To {example ? `${sample.first_name} ${sample.last_name}` : "each person"} · {step.day === 0 ? "sent first" : `day ${step.day}, if no reply`}
                </p>
                <p className="mt-0.5 text-[14px] font-semibold text-gray-950 dark:text-foreground">
                  {step.subject ? <MergeText text={step.subject} values={values} /> : <span className="text-gray-400">No subject</span>}
                </p>
              </div>
              <div className="whitespace-pre-line px-3.5 py-3 text-[13px] leading-relaxed text-gray-800 dark:text-muted-foreground">
                {step.body ? <MergeText text={plainBody(step.body).trim()} values={values} opener={sample.opener} /> : <span className="text-gray-400">No message yet.</span>}
              </div>
            </div>
          </>
        ) : (
          <p className="whitespace-pre-line text-[13px] leading-relaxed text-gray-700 dark:text-muted-foreground">{step.text || (step.action === "view_profile" ? "Visits their LinkedIn profile so your name shows up before the invite." : "No note.")}</p>
        )}
        {stats?.waiting ? (
          <p className="mt-4 flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            <Clock className="h-3 w-3" /> {plural(stats.waiting, "person")} on this step{stats.next_send_at ? ` · next send ${when(stats.next_send_at)}` : ""}
          </p>
        ) : null}
        {step.channel === "email" ? (
          <p className="mt-3 text-[11px] text-gray-400">This is the shared version: Quill writes each person their own email from it.</p>
        ) : null}
      </div>
    </div>
  );
}

export function ActivityList({ title, rows, empty, kind }: { title: string; rows: SendRow[]; empty: string; kind: "upcoming" | "sent" }) {
  return (
    <section className="rounded-[24px] border border-black/[0.06] bg-white p-4 dark:border-white/[0.08] dark:bg-card">
      <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{title}</p>
      {rows.length ? (
        <ul className="mt-2 divide-y divide-gray-100 dark:divide-border">
          {rows.slice(0, 6).map((r, i) => (
            <li key={i} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-gray-950 dark:text-foreground">{r.lead_name || r.lead_email || "Prospect"}</p>
                <p className="truncate text-[11px] text-gray-500">Email {r.step_order ?? "?"} · {r.subject}</p>
              </div>
              <span className="shrink-0 text-right text-[11px] text-gray-500">
                {kind === "upcoming" ? when(r.next_send_at) : when(r.sent_at)}
                {kind === "sent" && r.bounced ? <span className="block text-red-600">Bounced</span> : kind === "sent" && r.unsubscribed ? <span className="block text-amber-700">Unsubscribed</span> : kind === "sent" && r.opened ? <span className="block text-emerald-700">Opened</span> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}


/** SWR keys shared with the pages, so they fetch once. */
export const sequencePlanKey = (ws: string, id: string) => ["outbound-campaign-sequence", ws, id] as const;
export const sequenceAnalyticsKey = (ws: string, seqId: string) => `email-sequence-analytics-${ws}-${seqId}`;

export function useSequenceAnalytics(ws: string | null | undefined, seqId: string | null | undefined) {
  return useSWR<SequenceAnalytics>(
    ws && seqId ? sequenceAnalyticsKey(ws, seqId) : null,
    () => apiClient.getEmailSequenceAnalytics(ws, seqId),
    { refreshInterval: 30000 },
  );
}

export type CampaignSequenceHandle = {
  /** Open the builder, on a step. */
  edit: (at?: number) => void;
  /** Open the inbox preview, on a step (default: the first email). */
  preview: (at?: number) => void;
};

export const CampaignSequence = forwardRef<
  CampaignSequenceHandle,
  {
    workspaceId: string;
    campaign: Campaign;
    canEdit: boolean;
    /** Shown on the right of the "Sequence" heading row. */
    actions?: ReactNode;
    /** Hide the heading row (when the page has its own). */
    bare?: boolean;
  }
>(function CampaignSequence({ workspaceId, campaign: c, canEdit, actions, bare }, ref) {
  const [selected, setSelected] = useState(0);
  // The builder: a working copy of the steps while it's open.
  const [draft, setDraft] = useState<ChannelStep[] | null>(null);
  const [draftSel, setDraftSel] = useState(0);
  const [saving, setSaving] = useState(false);
  const [writing, setWriting] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);

  const { data: plan, mutate: mutatePlan } = useSWR(sequencePlanKey(workspaceId, c.id), () =>
    outbound.getCampaignSequence(workspaceId, c.id),
  );
  const { data: analytics } = useSequenceAnalytics(workspaceId, c.email_sequence);
  const { data: mailboxes = [] } = useSWR(["outbound-mailboxes", workspaceId], () => outbound.listMailboxes(workspaceId));

  const steps = useMemo(() => plan?.steps ?? [], [plan]);
  const statsByOrder = useMemo(() => new Map((analytics?.steps ?? []).map((s) => [s.step_order, s])), [analytics]);
  /** Analytics are per email (step_order 1, 2...); the plan mixes in LinkedIn steps. */
  const statsFor = (list: ChannelStep[]) => (i: number) =>
    list[i]?.channel === "email" ? statsByOrder.get(list.slice(0, i + 1).filter((s) => s.channel === "email").length) : undefined;
  const maxSent = Math.max(0, ...(analytics?.steps ?? []).map((s) => s.sent));
  const firstEmail = steps.findIndex((s) => s.channel === "email");
  const sel = Math.min(selected, Math.max(0, steps.length - 1));

  const openBuilder = (at: number) => {
    setDraft(steps.map((s) => ({ ...s })));
    setDraftSel(at);
  };

  useImperativeHandle(ref, () => ({
    edit: (at) => openBuilder(at ?? sel),
    preview: (at) => setPreview(at ?? Math.max(0, firstEmail)),
  }));

  const saveBuilder = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const res = await outbound.saveCampaignSequence(workspaceId, c.id, draft);
      await mutatePlan(res, false);
      setDraft(null);
      toast.success("Sequence saved");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the sequence"));
    } finally {
      setSaving(false);
    }
  };
  /** Quill writes the steps that have no words (or the ones being rewritten). */
  const writeCopy = async (base: ChannelStep[], clear: number[] = []) => {
    if (writing || planProblems(base).length) return;
    const request = base.map((s, i) => (clear.includes(i) ? mk(s.action, s.wait_days) : s));
    if (!request.some(needsCopy)) return;
    setWriting(true);
    setDraft(request);
    try {
      const res = await outbound.writeCopy(workspaceId, {
        icp_id: c.icp,
        channel_steps: request,
        ...(c.mode === "autopilot" && c.tone ? { tone: c.tone } : {}),
      });
      setDraft((cur) => (cur ?? request).map((s, i) => {
        const w = res.steps[i];
        return w && w.action === s.action && needsCopy(s) ? { ...s, subject: w.subject, body: w.body, text: w.text } : s;
      }));
    } catch (err) {
      toast.error(errorMessage(err, "Could not write the messages"));
    } finally {
      setWriting(false);
    }
  };

  const { state } = stateOf(c);
  const emailCount = steps.filter((s) => s.channel === "email").length;
  const sender = mailboxes.find((m) => c.mailbox_ids?.includes(m.id)) ?? mailboxes.find((m) => m.status === "connected");
  const mailboxLabel = mailboxes.find((m) => c.mailbox_ids?.includes(m.id))?.email_address ?? "No mailbox yet";
  const fromName = sender?.display_name || sender?.email_address?.split("@")[0] || "You";
  const timed = withDays(steps);

  return (
    <>
      {bare ? null : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-gray-950 dark:text-foreground">Sequence</p>
          <div className="flex flex-wrap items-center gap-2">
            {plan?.locked ? <p className="text-[11px] text-gray-500">People are in it: words and waits can change, steps can&apos;t.</p> : null}
            {emailCount ? (
              <button type="button" onClick={() => setPreview(firstEmail)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-800 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground">
                <Eye className="h-3.5 w-3.5" /> Preview in inbox
              </button>
            ) : null}
            {actions}
          </div>
        </div>
      )}
      {!plan ? (
        <div className="py-16"><SectionLoader /></div>
      ) : !steps.length ? (
        <div className="mt-3 flex flex-col items-center rounded-[24px] border border-dashed border-gray-200 bg-white px-6 py-14 text-center dark:border-border dark:bg-card">
          <p className="text-sm font-semibold text-gray-950 dark:text-foreground">No steps yet</p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            {c.mode === "manual" ? "Build the sequence step by step: you write each email." : "Quill writes the sequence once Scout has found people."}
          </p>
          {canEdit ? (
            <button type="button" onClick={() => openBuilder(0)}
              className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-full bg-gray-950 px-3.5 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
              <PenLine className="h-3.5 w-3.5" /> Build the sequence
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <SequenceCanvas steps={steps} statsFor={statsFor(steps)} selected={sel} onSelect={setSelected} maxSent={maxSent} mailboxLabel={mailboxLabel} />
          <div className="space-y-4">
            <StepDetail step={timed[sel]} index={sel} stats={statsFor(steps)(sel)} canEdit={canEdit} onEdit={() => openBuilder(sel)} onPreview={() => setPreview(sel)} fromName={fromName} />
            <ActivityList title="Sending next" kind="upcoming" rows={analytics?.upcoming ?? []}
              empty={c.status === "draft" ? "Nothing scheduled: this is a draft." : state === "mailbox" ? "Nothing scheduled: connect a mailbox first." : "Nothing scheduled yet."} />
            <ActivityList title="Recently sent" kind="sent" rows={analytics?.recently_sent ?? []} empty="Nothing sent yet." />
          </div>
        </div>
      )}

      <SequenceEditor
        open={!!draft}
        onClose={() => setDraft(null)}
        title={c.name}
        steps={draft ?? []}
        onChange={(next, select) => {
          setDraft(next);
          if (select !== undefined) setDraftSel(Math.min(next.length - 1, Math.max(0, select)));
        }}
        selected={Math.min(draftSel, Math.max(0, (draft?.length ?? 1) - 1))}
        onSelect={setDraftSel}
        writing={writing}
        onWriteMissing={() => draft && void writeCopy(draft)}
        onRewrite={(i) => draft && void writeCopy(draft, [i])}
        mailboxLabel={mailboxLabel}
        linkedinLabel="LinkedIn account"
        statusLabel={c.status === "draft" ? "Draft" : c.status === "active" ? "Live" : "Paused"}
        onDone={() => void saveBuilder()}
        doneLabel="Save"
        saving={saving}
        locked={!!plan?.locked}
        saved
        stepBadge={(i) => {
          const st = draft ? statsFor(draft)(i) : undefined;
          return st?.sent ? (
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-gray-500 ring-1 ring-gray-200 dark:bg-card">
              {st.sent} sent · {pct(st.opened, st.sent)}% opened · {st.replied} replied
            </span>
          ) : null;
        }}
      />

      <EmailPreviewDialog open={preview !== null} onClose={() => setPreview(null)} steps={timed} start={preview ?? 0}
        fromEmail={sender?.email_address ?? ""} fromName={fromName} />
    </>
  );
});
