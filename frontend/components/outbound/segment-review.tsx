"use client";

/**
 * Autopilot's review stop: Atlas proposed segments from your website. Before
 * Scout spends anything you pick which run, edit any of them, add a meeting
 * link, and chat with Atlas to change them. Approving carries on the run.
 */

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import toast from "react-hot-toast";
import { ArrowRight, CalendarClock, Check, Loader2, Pencil, Send, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IcpEditor } from "@/components/outbound/outbound-ui";
import { AgentAvatar } from "@/components/outbound/agents";
import { SampleSizePicker } from "@/components/outbound/sample-size";
import { cn } from "@/lib/utils";
import {
  errorMessage,
  normalizeIcpDraft,
  outbound,
  type AutostartChatMessage,
  type AutostartJob,
  type AutostartReview,
  type IcpDraft,
} from "@/lib/outbound";

type Segment = AutostartReview["segments"][number];

const SUGGESTIONS = [
  "Only companies in the United States",
  "Add a segment for marketing agencies",
  "Focus on founders at companies under 50 people",
];

const SENIORITY: Record<string, string> = { c_suite: "C-suite", vp: "VP" };

function chips(s: Segment): string[] {
  const f = s.filters || {};
  const size = (f.organization_num_employees_ranges ?? []).map((r) => {
    const [a, b] = r.split(",").map(Number);
    return b >= 1000000 ? `${a.toLocaleString()}+ people` : `${a}–${b} people`;
  });
  return [
    ...(f.person_titles ?? []).slice(0, 3),
    ...(f.person_seniorities ?? []).map((x) => SENIORITY[x] ?? x.charAt(0).toUpperCase() + x.slice(1)),
    ...(f.person_locations ?? f.organization_locations ?? []).slice(0, 2),
    ...size.slice(0, 2),
    ...(f.organization_industries ?? []).slice(0, 2),
  ];
}

function SegmentCard({
  workspaceId,
  segment,
  selected,
  onToggle,
  disabled,
  onSaved,
  index = 0,
}: {
  index?: number;
  workspaceId: string;
  segment: Segment;
  selected: boolean;
  onToggle: () => void;
  disabled: boolean;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<IcpDraft>(() => normalizeIcpDraft(segment));
  const [saving, setSaving] = useState(false);
  const tags = chips(segment);

  const save = async () => {
    if (!draft.name.trim()) {
      toast.error("Give the segment a name.");
      return;
    }
    setSaving(true);
    try {
      const { name, description, filters, persona, exclusions } = draft;
      await outbound.updateIcp(workspaceId, segment.id, { name, description, filters, persona, exclusions });
      // Re-count who it reaches with the new filters (free).
      await outbound.previewIcp(workspaceId, segment.id).catch(() => null);
      toast.success("Segment saved");
      setEditing(false);
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't save the segment."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <li
      style={{ animationDelay: `${150 + index * 160}ms` }}
      className={cn(
        "animate-in fade-in slide-in-from-bottom-3 duration-500 fill-mode-both motion-reduce:animate-none",
        "rounded-2xl border bg-white transition-colors dark:bg-card",
        selected ? "border-[#3f8f43]/50 shadow-[0_0_0_3px_rgba(63,143,67,0.08)]" : "border-gray-200 dark:border-border",
      )}
    >
      <div className="flex items-start gap-3 p-4">
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`Run ${segment.name}`}
          disabled={disabled && !selected}
          onClick={onToggle}
          className={cn(
            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors disabled:opacity-40",
            selected ? "border-[#3f8f43] bg-[#3f8f43] text-white" : "border-gray-300 bg-white dark:bg-background",
          )}
        >
          {selected ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[15px] font-semibold text-gray-950 dark:text-foreground">{segment.name}</p>
            {segment.fit_score ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">{segment.fit_score}% fit</span>
            ) : null}
            {segment.estimated_total !== null && segment.estimated_total !== undefined ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-muted">
                <Users className="h-3 w-3" /> {segment.estimated_total.toLocaleString()} people
              </span>
            ) : null}
          </div>
          {segment.description ? <p className="mt-1 text-[13px] leading-relaxed text-gray-600 dark:text-muted-foreground">{segment.description}</p> : null}
          {tags.length && !editing ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <span key={t} className="rounded-full border border-black/[0.07] px-2 py-0.5 text-[11px] text-gray-700 dark:border-white/10 dark:text-foreground">{t}</span>
              ))}
            </div>
          ) : null}
          {segment.persona?.angle && !editing ? (
            <p className="mt-2 text-[12px] text-gray-500"><span className="font-medium text-gray-700 dark:text-foreground">Angle:</span> {segment.persona.angle}</p>
          ) : null}
        </div>
        {!editing ? (
          <button
            type="button"
            onClick={() => {
              setDraft(normalizeIcpDraft(segment));
              setEditing(true);
            }}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-gray-200 px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:text-foreground"
          >
            <Pencil className="h-3.5 w-3.5" /> Edit
          </button>
        ) : null}
      </div>
      {editing ? (
        <div className="border-t border-gray-100 px-4 pb-4 pt-4 dark:border-border">
          <IcpEditor value={draft} onChange={setDraft} disabled={saving} idPrefix={`review-${segment.id}`} />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" size="sm" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={() => void save()} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save segment
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function AtlasChat({ workspaceId, job, onReview }: { workspaceId: string; job: AutostartJob; onReview: () => unknown }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const messages: AutostartChatMessage[] = job.review?.chat ?? [];
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, sending]);

  const send = async (message: string) => {
    const m = message.trim();
    if (!m || sending) return;
    setSending(m);
    setText("");
    try {
      await outbound.chatAutostart(workspaceId, job.id, m);
      // Keep the pending bubble until the refreshed chat (with Atlas's reply) is in.
      await onReview();
    } catch (err) {
      setText(m);
      toast.error(errorMessage(err, "Atlas couldn't answer. Try again."));
    } finally {
      setSending(null);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(text);
    }
  };

  return (
    <div className="flex h-full flex-col rounded-2xl border border-gray-200 bg-white dark:border-border dark:bg-card">
      <div className="flex items-center gap-2.5 border-b border-gray-100 px-4 py-3 dark:border-border">
        <AgentAvatar id="atlas" size="sm" />
        <div>
          <p className="text-[13px] font-semibold text-gray-950 dark:text-foreground">Ask Atlas</p>
          <p className="text-[11px] text-muted-foreground">Change, add or drop segments in plain words</p>
        </div>
      </div>
      <div className="max-h-[340px] min-h-[180px] flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {!messages.length && !sending ? (
          <div className="space-y-2">
            <p className="text-[12px] text-muted-foreground">Try:</p>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void send(s)}
                className="block w-full rounded-xl border border-dashed border-gray-200 px-3 py-2 text-left text-[12px] text-gray-700 hover:border-gray-300 hover:bg-gray-50 dark:border-border dark:text-foreground"
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}
        {messages.map((m, i) => (
          <Bubble key={i} role={m.role} text={m.text} />
        ))}
        {sending ? (
          <>
            <Bubble role="user" text={sending} />
            <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Atlas is updating the segments…
            </p>
          </>
        ) : null}
        <div ref={endRef} />
      </div>
      <div className="border-t border-gray-100 p-3 dark:border-border">
        <div className="flex items-end gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 focus-within:border-gray-400 dark:border-border dark:bg-background">
          <textarea
            value={text}
            rows={1}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            placeholder="e.g. Drop the founders segment"
            aria-label="Message Atlas"
            className="[field-sizing:content] max-h-28 min-h-6 flex-1 resize-none bg-transparent text-[13px] outline-none"
          />
          <button
            type="button"
            aria-label="Send"
            disabled={!text.trim() || !!sending}
            onClick={() => void send(text)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-950 text-white disabled:opacity-30 dark:bg-foreground dark:text-background"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
        <p className="mt-1.5 text-[10px] text-muted-foreground">Each message uses a small number of credits.</p>
      </div>
    </div>
  );
}

function Bubble({ role, text }: { role: "user" | "atlas"; text: string }) {
  if (role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-gray-950 px-3 py-2 text-[13px] text-white dark:bg-foreground dark:text-background">{text}</p>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <AgentAvatar id="atlas" size="xs" className="mt-1" />
      <p className="max-w-[85%] rounded-2xl rounded-bl-md bg-gray-100 px-3 py-2 text-[13px] text-gray-800 dark:bg-muted dark:text-foreground">{text}</p>
    </div>
  );
}

export function SegmentReview({
  workspaceId,
  job,
  onChanged,
}: {
  workspaceId: string;
  job: AutostartJob;
  /** Refetch the job (after an edit, a chat or approval). */
  onChanged: () => unknown;
}) {
  const review = job.review;
  const segments = review?.segments ?? [];
  const max = review?.max_segments ?? 5;
  const [selected, setSelected] = useState<string[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const [booking, setBooking] = useState(review?.booking_url ?? "");
  const bookingTouched = useRef(false);
  const [approving, setApproving] = useState(false);
  const [sample, setSample] = useState<number>(Math.min(review?.sample_size || 20, 20));

  // New segments (first load, or added by Atlas) start ticked; removed ones drop out.
  useEffect(() => {
    const ids = segments.map((s) => s.id);
    const fresh = ids.filter((id) => !seen.current.has(id));
    fresh.forEach((id) => seen.current.add(id));
    setSelected((cur) => [...cur.filter((id) => ids.includes(id)), ...fresh].slice(0, max));
  }, [segments.map((s) => s.id).join(","), max]); // eslint-disable-line react-hooks/exhaustive-deps

  // Atlas may save a meeting link from the chat: show it unless you typed one.
  useEffect(() => {
    if (!bookingTouched.current) setBooking(review?.booking_url ?? "");
  }, [review?.booking_url]);

  if (!review) return null;

  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= max ? cur : [...cur, id]));

  const approve = async () => {
    if (!selected.length) {
      toast.error("Pick at least one segment.");
      return;
    }
    setApproving(true);
    try {
      await outbound.approveAutostart(workspaceId, job.id, { icp_ids: selected, booking_url: booking.trim(), sample_size: sample });
      toast.success(`Starting ${selected.length} segment${selected.length === 1 ? "" : "s"}. Scout is finding people now.`);
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't start these segments."));
    } finally {
      setApproving(false);
    }
  };

  const people = segments.filter((s) => selected.includes(s.id)).reduce((n, s) => n + (s.estimated_total ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <div>
            <p className="text-[15px] font-semibold text-gray-950 dark:text-foreground">Who should your team reach?</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Atlas suggested these from your website. Tick the ones to run, edit any of them, or ask Atlas to change them. Nothing is spent until you start.
            </p>
          </div>
          <ul className="space-y-3">
            {segments.map((s, i) => (
              <SegmentCard
                index={i}
                key={`${s.id}-${s.updated_at}`}
                workspaceId={workspaceId}
                segment={s}
                selected={selected.includes(s.id)}
                onToggle={() => toggle(s.id)}
                disabled={selected.length >= max}
                onSaved={() => onChanged()}
              />
            ))}
          </ul>
          {selected.length >= max ? <p className="text-[11px] text-muted-foreground">Up to {max} segments at a time.</p> : null}

          {!review.has_mailbox ? (
            <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-border dark:bg-card">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">
                <Users className="h-4 w-4 text-gray-400" /> People to find before you connect a mailbox
              </p>
              <p className="mb-3 mt-0.5 text-[12px] text-muted-foreground">
                Scout finds this many people in each segment and Quill writes to them, so they&apos;re ready the moment a mailbox is connected. After that, sending runs every day.
              </p>
              <SampleSizePicker
                value={sample}
                onChange={setSample}
                costPerLead={review.cost_per_lead}
                segments={Math.max(1, selected.length)}
                reachable={people || undefined}
              />
            </div>
          ) : null}

          <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-border dark:bg-card">
            <label htmlFor="review-booking" className="flex items-center gap-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">
              <CalendarClock className="h-4 w-4 text-gray-400" /> Meeting link <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <p className="mt-0.5 text-[12px] text-muted-foreground">When someone wants to talk, Echo sends this link so they can book a time.</p>
            <input
              id="review-booking"
              value={booking}
              onChange={(e) => {
                bookingTouched.current = true;
                setBooking(e.target.value);
              }}
              placeholder="https://cal.com/you/intro"
              className="mt-2.5 h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-[13px] outline-none focus:border-gray-400 dark:border-border dark:bg-background"
            />
          </div>
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <AtlasChat workspaceId={workspaceId} job={job} onReview={onChanged} />
        </aside>
      </div>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0f1a12]/95 px-5 py-3.5 text-white shadow-[0_24px_60px_-20px_rgba(15,26,18,0.7)] backdrop-blur">
        <p className="text-[13px] text-white/70">
          <span className="font-semibold text-white">
            {selected.length ? `${selected.length} segment${selected.length === 1 ? "" : "s"} picked` : "Pick at least one segment"}
          </span>
          {selected.length && people ? ` · about ${people.toLocaleString()} people` : ""}
          {!review.has_mailbox && selected.length ? ` · finds ${sample === 0 ? "everyone" : sample.toLocaleString()} per segment` : ""}
          {booking.trim() ? " · meeting link set" : ""}
        </p>
        <button
          type="button"
          disabled={!selected.length || approving}
          onClick={() => void approve()}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#c8f04a] px-5 text-sm font-semibold text-[#0f1a12] hover:bg-[#d4f56a] disabled:opacity-50"
        >
          {approving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Approve and start <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
