/**
 * Shared pieces of the event flow: polling an event run, the hashtags card, and
 * the "Who to meet" group picker with its summary rail.
 */
import { useState, type ReactNode } from "react";
import useSWR from "swr";
import { CalendarDays, Check, Lightbulb, Loader2, Plus, Search, Sparkles, Target, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { outbound, type EventGroup, type EventProspectJob, type EventRole } from "@/lib/outbound";

export const MAX_HASHTAGS = 10;

export const ROLE_LABEL: Record<EventRole, string> = {
  attending: "Attending",
  exhibiting: "Exhibiting",
  sponsoring: "Sponsoring",
  speaking: "Speaking",
};

const WORKING = new Set(["searching", "adding"]);

/** One event run, polled while the backend is working on it. */
export function useEventJob(workspaceId: string | undefined, jobId: string | null, onSettled?: () => void) {
  return useSWR(
    workspaceId && jobId ? ["outbound-event-job", workspaceId, jobId] : null,
    () => outbound.getEventJob(workspaceId as string, jobId as string),
    {
      shouldRetryOnError: false,
      refreshInterval: (latest) => (latest && WORKING.has(latest.status) ? 3000 : 0),
      onSuccess: (latest) => {
        if (!WORKING.has(latest.status)) onSettled?.();
      },
    },
  );
}

export function isWorking(job: EventProspectJob | undefined | null): boolean {
  return Boolean(job && WORKING.has(job.status));
}

function cleanTag(value: string): string {
  return value.replace(/[^\p{L}\p{N}_]/gu, "").slice(0, 60);
}

function HashtagChip({ tag, onRemove }: { tag: string; onRemove?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#eef8e2] py-1 pl-2.5 pr-2 text-[13px] font-medium text-[#24552a] dark:bg-[#3f8f43]/15 dark:text-[#c8f04a]">
      #{tag}
      {onRemove ? (
        <button type="button" onClick={onRemove} aria-label={`Remove #${tag}`} className="-mr-1 rounded-full p-0.5 hover:bg-black/10">
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </span>
  );
}

/* ---------- Who to meet ---------- */

/** "Mar 3–5, 2027" -> days until Mar 3, 2027; null when the date can't be read or has passed. */
export function daysToGo(date?: string): number | null {
  if (!date) return null;
  const first = date.replace(/(\d{1,2})\s*[–-]\s*\d{1,2}/, "$1").replace(/(\d)(st|nd|rd|th)\b/g, "$1");
  const t = Date.parse(first);
  if (Number.isNaN(t)) return null;
  const days = Math.ceil((t - Date.now()) / 86_400_000);
  return days >= 0 ? days : null;
}

function siteName(url?: string): string {
  if (!url) return "";
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Hashtags card; editable when onChange is given, with "Search again" once they differ from the run's. */
export function EventHashtagsCard({
  tags,
  onChange,
  eventUrl,
  dirty,
  onResearch,
  researching,
}: {
  tags: string[];
  onChange?: (tags: string[]) => void;
  eventUrl?: string;
  dirty?: boolean;
  onResearch?: () => void;
  researching?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const site = siteName(eventUrl);
  const commit = () => {
    const tag = cleanTag(draft);
    if (onChange && tag && !tags.some((t) => t.toLowerCase() === tag.toLowerCase()) && tags.length < MAX_HASHTAGS) {
      onChange([...tags, tag]);
    }
    setDraft("");
    setAdding(false);
  };
  return (
    <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-border dark:bg-card">
      <div className="flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0a66c2] text-[13px] font-bold text-white" aria-hidden="true">
          in
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900 dark:text-foreground">
            Event hashtags
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
              LinkedIn only
            </span>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Scout finds people posting with these tags on LinkedIn and adds them to your groups. Emails don&apos;t use them.
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {tags.map((t) => (
          <HashtagChip key={t} tag={t} onRemove={onChange && tags.length > 1 ? () => onChange(tags.filter((x) => x !== t)) : undefined} />
        ))}
        {onChange && tags.length < MAX_HASHTAGS ? (
          adding ? (
            <input
              autoFocus
              value={draft}
              aria-label="New hashtag"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit();
                } else if (e.key === "Escape") {
                  setDraft("");
                  setAdding(false);
                }
              }}
              placeholder="#hashtag"
              className="h-7 w-36 rounded-full border border-gray-300 px-3 text-[13px] outline-none focus:border-gray-500 dark:border-border dark:bg-background"
            />
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[13px] text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-muted dark:hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" /> Add hashtag
            </button>
          )
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2.5 dark:border-border">
        <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          <Sparkles className="h-3 w-3" />
          {site ? `Atlas found these on ${site}` : "Suggested by Atlas from the event"}
        </p>
        {dirty && onResearch ? (
          <Button size="sm" onClick={onResearch} disabled={researching || !tags.length}>
            {researching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Update results
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-gray-100 bg-gray-50/70 px-3 py-2 dark:border-border dark:bg-background/40">
      <p className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
        <Icon className="h-3 w-3" /> {label}
      </p>
      <p className="mt-0.5 line-clamp-2 text-[13px] font-medium text-gray-800 dark:text-foreground" title={value}>
        {value || "—"}
      </p>
    </div>
  );
}

const GROUP_TINTS = [
  "bg-[#eef8e2] text-[#2f6b35]",
  "bg-violet-50 text-violet-600",
  "bg-amber-50 text-amber-600",
  "bg-rose-50 text-rose-600",
  "bg-sky-50 text-sky-600",
];

function GroupCard({
  group,
  index,
  selected,
  onToggle,
  disabled,
}: {
  group: EventGroup;
  index: number;
  selected: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={selected}
      className={cn(
        "w-full rounded-xl border p-4 text-left transition-all disabled:cursor-not-allowed disabled:opacity-60",
        selected
          ? "border-[#3f8f43] bg-[#f6fbef] ring-2 ring-[#3f8f43]/15 dark:bg-[#3f8f43]/10"
          : "border-gray-200 bg-white hover:border-gray-300 dark:border-border dark:bg-card",
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", GROUP_TINTS[index % GROUP_TINTS.length])}>
          <Users className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-gray-950 dark:text-foreground">{group.name}</p>
          {index === 0 ? (
            <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[#3f8f43] dark:text-[#c8f04a]">
              <Sparkles className="h-3 w-3" /> Atlas&apos;s top pick
            </p>
          ) : null}
        </div>
        <span
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border",
            selected ? "border-[#3f8f43] bg-[#3f8f43] text-white" : "border-gray-300 bg-white dark:border-border dark:bg-card",
          )}
        >
          {selected ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
        </span>
      </div>
      {group.description ? <p className="mt-2.5 text-[13px] text-gray-600 dark:text-muted-foreground">{group.description}</p> : null}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Fact icon={Users} label="Who" value={group.who} />
        <Fact icon={CalendarDays} label="At the event" value={`${group.people} ${group.people === 1 ? "person" : "people"}`} />
        <Fact icon={Target} label="Goal" value={group.goal} />
      </div>
    </button>
  );
}

/** The group picker: hashtags card, then the groups in a dark panel. */
export function WhoToMeet({
  job,
  selected,
  onChange,
  disabled,
  hashtags,
}: {
  job: EventProspectJob;
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  /** Replaces the read-only hashtags card, e.g. with an editable one. */
  hashtags?: ReactNode;
}) {
  const hashtagCard = hashtags ?? <EventHashtagsCard tags={job.hashtags} eventUrl={job.event_url} />;

  if (!job.groups.length) {
    return (
      <div className="space-y-4">
        {hashtagCard}
        <div className="rounded-2xl border border-dashed border-gray-200 p-8 text-center dark:border-border">
          <p className="text-sm font-medium text-gray-900 dark:text-foreground">Nobody has posted with these hashtags yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Try the event&apos;s own hashtag, or search again closer to the event.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {hashtagCard}
      <div className="overflow-hidden rounded-2xl bg-[#0f1a12] p-1.5">
        <div className="flex items-center justify-between gap-3 px-3.5 py-3 text-white">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10">
              <Users className="h-4 w-4 text-[#c8f04a]" />
            </span>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
                People to meet at this event
                <span className="rounded-full bg-[#c8f04a] px-1.5 py-px text-[10px] font-bold text-[#0f1a12]">AI</span>
              </p>
              <p className="mt-0.5 text-xs text-white/60">
                {job.groups.length} group{job.groups.length === 1 ? "" : "s"} from {job.people_found} people posting about
                it, ranked by fit with what you sell.
              </p>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-2xl font-semibold tabular-nums text-[#c8f04a]">{selected.length}</p>
            <p className="text-[10px] uppercase tracking-wide text-white/60">selected</p>
          </div>
        </div>
        <div className="space-y-2 rounded-xl bg-gray-50 p-2 dark:bg-background">
          {job.groups.map((g, i) => (
            <GroupCard
              key={g.id}
              group={g}
              index={i}
              disabled={disabled}
              selected={selected.includes(g.id)}
              onToggle={() => onChange(selected.includes(g.id) ? selected.filter((x) => x !== g.id) : [...selected, g.id])}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Rough planning numbers for the rail: about 3 in 100 people reached book a meeting. */
const MEETING_GOAL = 15;
const MEETING_RATE = 0.03;

/** Dark summary rail: who the picked groups add up to. */
export function WhoYoullMeet({ job, selected, footer }: { job: EventProspectJob; selected: string[]; footer?: ReactNode }) {
  const picked = job.groups.filter((g) => selected.includes(g.id));
  const people = picked.reduce((n, g) => n + g.people, 0);
  const companies = new Set(
    (job.people ?? [])
      .filter((p) => selected.includes(p.group) && p.company_guess)
      .map((p) => (p.company_guess as string).toLowerCase()),
  ).size;
  const meetings = Math.round(people * MEETING_RATE);
  const needed = Math.ceil(MEETING_GOAL / MEETING_RATE);
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-[#0f1a12] p-5 text-white">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
            <Users className="h-4 w-4 text-[#c8f04a]" />
          </span>
          <div>
            <p className="text-sm font-semibold">Who you&apos;ll meet</p>
            <p className="text-xs text-white/60">
              From {picked.length} selected
            </p>
          </div>
        </div>
        <div className="mt-4 rounded-xl bg-white/5 p-4">
          <p className="text-[13px] text-white/70">
            <span className="text-3xl font-semibold tabular-nums text-white">{people}</span> people
            {companies ? ` at ${companies} companies` : ""}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#c8f04a] transition-all"
              style={{ width: `${Math.min(100, Math.round((meetings / MEETING_GOAL) * 100))}%` }}
            />
          </div>
          <p className="mt-1.5 flex justify-between font-mono text-[11px] text-white/50">
            <span>
              ~{meetings} / {MEETING_GOAL} meetings
            </span>
            <span>estimate</span>
          </p>
        </div>
        {picked.length ? (
          <>
            <p className="mt-4 text-[10px] font-semibold uppercase tracking-wide text-white/50">By group</p>
            <ul className="mt-2 space-y-2 text-xs">
              {picked.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-3">
                  <span className="truncate text-white/80">{g.name}</span>
                  <span className="tabular-nums text-white">{g.people}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <p className="mt-4 inline-flex items-start gap-1.5 border-t border-white/10 pt-3 text-[11px] text-white/60">
          <Check className="mt-px h-3 w-3 shrink-0 text-[#c8f04a]" />
          Previewing is free. Scout only uses credits once you launch.
        </p>
      </div>
      <div className="flex gap-2 rounded-2xl border border-[#3f8f43]/20 bg-[#f6fbef] p-4 text-xs text-[#24552a] dark:bg-[#3f8f43]/10 dark:text-[#c8f04a]">
        <Lightbulb className="h-4 w-4 shrink-0" />
        <p>
          To hit {MEETING_GOAL} meetings, Atlas plans to reach about {needed} people.{" "}
          {people >= needed ? "You have enough here." : "Pick more groups, or add hashtags to find more people."}
        </p>
      </div>
      {footer}
    </div>
  );
}
