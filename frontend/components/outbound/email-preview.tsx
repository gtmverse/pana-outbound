/**
 * See a sequence the way the prospect will: an inbox, the email open in the
 * reading pane, follow-ups threaded under the first one, fields filled with a
 * sample person. Also the inline text used in the step panel.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Archive,
  ChevronDown,
  Forward,
  Inbox,
  Monitor,
  MoreVertical,
  Reply,
  Search,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { ChannelStep } from "@/lib/outbound";
import { VARIABLES } from "@/lib/sequencePlan";

export type SamplePerson = {
  key: string;
  first_name: string;
  last_name: string;
  company: string;
  title: string;
  email: string;
  opener: string;
};

export const SAMPLE_PEOPLE: SamplePerson[] = [
  {
    key: "alex",
    first_name: "Alex",
    last_name: "Rivera",
    company: "Northwind",
    title: "Head of Sales",
    email: "alex@northwind.io",
    opener: "Saw Northwind just opened a second office in Austin. Congrats on the growth.",
  },
  {
    key: "priya",
    first_name: "Priya",
    last_name: "Shah",
    company: "Lumen Labs",
    title: "Founder & CEO",
    email: "priya@lumenlabs.co",
    opener: "Your post on hiring your first AE before product-market fit stuck with me.",
  },
  {
    key: "marcus",
    first_name: "Marcus",
    last_name: "Lee",
    company: "Brightpath",
    title: "VP Growth",
    email: "marcus.lee@brightpath.com",
    opener: "Congrats on the Series A. Brightpath doubling the sales team is a big step.",
  },
];

/** The engine's fields, per person. */
function fieldsFor(p: SamplePerson, senderName: string, senderEmail = "you@yourcompany.com"): Record<string, string> {
  return {
    first_name: p.first_name,
    last_name: p.last_name,
    company: p.company,
    job_title: p.title,
    lead_first_name: p.first_name,
    lead_last_name: p.last_name,
    lead_company: p.company,
    lead_title: p.title,
    lead_name: `${p.first_name} ${p.last_name}`,
    display_name: `${p.first_name} ${p.last_name}`,
    lead_email: p.email,
    lead_phone: "+1 415 555 0134",
    account_name: p.company,
    sender_name: senderName,
    sender_email: senderEmail,
    company_name: "Your company",
  };
}

/** Bodies may be stored as HTML: show them as the plain paragraphs they read as. */
export function plainBody(body: string): string {
  if (!/<[a-z][\s\S]*>/i.test(body)) return body;
  return body
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const FIELD = /(\{\{?\s*[a-z_]+\s*\}?\})/g;
const IS_FIELD = /^\{\{?\s*[a-z_]+\s*\}?\}$/;
const fieldName = (t: string) => t.replace(/[{}\s]/g, "");

const FIELD_LABEL: Record<string, string> = Object.fromEntries(
  [...VARIABLES.email, ...VARIABLES.linkedin].map((v) => [v.key, v.label]),
);

/**
 * Text with its fields shown. `values` given: filled in (the opener marked as
 * Quill's when `mark`); left out: each field is a chip.
 */
export function MergeText({
  text,
  values,
  opener,
  mark = true,
}: {
  text: string;
  values?: Record<string, string>;
  opener?: string;
  mark?: boolean;
}) {
  const parts = text.split(FIELD);
  return (
    <>
      {parts.map((part, i) => {
        if (!IS_FIELD.test(part)) return <span key={i}>{part}</span>;
        const name = fieldName(part);
        if (name === "personalized_line") {
          if (values && opener) {
            return mark ? (
              <span key={i} title="Quill writes this line for each person" className="rounded bg-violet-100/80 px-0.5 text-violet-950 decoration-violet-300 dark:bg-violet-500/20 dark:text-violet-100">
                {opener}
              </span>
            ) : (
              <span key={i}>{opener}</span>
            );
          }
          return (
            <span key={i} className="inline-flex items-center gap-1 rounded-md bg-violet-100 px-1.5 py-px align-baseline text-[0.92em] font-medium text-violet-800 dark:bg-violet-500/20 dark:text-violet-200">
              <Sparkles className="h-3 w-3" /> Quill writes an opener for each person
            </span>
          );
        }
        if (values && values[name] !== undefined) {
          return mark ? (
            <span key={i} title={FIELD_LABEL[name] ?? name} className="rounded bg-sky-100/70 px-0.5 dark:bg-sky-500/20">
              {values[name]}
            </span>
          ) : (
            <span key={i}>{values[name]}</span>
          );
        }
        return (
          <span key={i} className="rounded-md bg-sky-100 px-1.5 py-px align-baseline text-[0.92em] font-medium text-sky-800 dark:bg-sky-500/20 dark:text-sky-200">
            {FIELD_LABEL[name] ?? name}
          </span>
        );
      })}
    </>
  );
}

function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 4;
  const bg = ["bg-[#3f8f43]", "bg-sky-600", "bg-violet-600", "bg-amber-600"][hue];
  return (
    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white", bg, className)}>
      {initials || "?"}
    </span>
  );
}

/** The day each email lands, from the next weekday at 9:14 their time. */
function sendDate(day: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1 + day);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  d.setHours(9, 14 + (day % 7) * 3, 0, 0);
  return d;
}
const fmtLong = (d: Date) =>
  d.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const fmtShort = (d: Date) => d.toLocaleDateString([], { month: "short", day: "numeric" });

type EmailStep = ChannelStep & { day: number; n: number };

export function EmailPreviewDialog({
  open,
  onClose,
  steps,
  start = 0,
  fromEmail,
  fromName,
}: {
  open: boolean;
  onClose: () => void;
  /** All the plan's steps (LinkedIn ones are skipped). */
  steps: (ChannelStep & { day: number })[];
  /** Index into `steps` to open on. */
  start?: number;
  fromEmail: string;
  fromName: string;
}) {
  const emails: EmailStep[] = useMemo(() => {
    let n = 0;
    return steps.flatMap((s) => (s.channel === "email" ? [{ ...s, n: ++n }] : []));
  }, [steps]);
  const startEmail = Math.max(0, steps.slice(0, start + 1).filter((s) => s.channel === "email").length - 1);
  const [at, setAt] = useState(startEmail);
  const [personKey, setPersonKey] = useState(SAMPLE_PEOPLE[0].key);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [mark, setMark] = useState(true);
  useEffect(() => {
    if (open) setAt(startEmail);
  }, [open, startEmail]);

  const person = SAMPLE_PEOPLE.find((p) => p.key === personKey) ?? SAMPLE_PEOPLE[0];
  const values = fieldsFor(person, fromName, fromEmail || undefined);
  const current = emails[Math.min(at, emails.length - 1)];
  const fill = (t: string) => t.replace(FIELD, (m) => (fieldName(m) === "personalized_line" ? person.opener : values[fieldName(m)] ?? m));
  const fromLabel = fromEmail || "you@yourcompany.com";

  if (!current) return null;
  // The thread so far: every email up to this one, newest open at the bottom.
  const thread = emails.slice(0, at + 1);
  const subjectOf = (e: EmailStep) => fill(e.subject || "No subject");
  const threadSubject = subjectOf(emails[0]);

  const message = (e: EmailStep, expanded: boolean) => {
    const date = sendDate(e.day);
    if (!expanded) {
      return (
        <button key={e.n} type="button" onClick={() => setAt(e.n - 1)}
          className="flex w-full items-center gap-3 border-b border-gray-100 px-5 py-3 text-left hover:bg-gray-50 dark:border-white/10 dark:hover:bg-white/5">
          <Avatar name={fromName} className="h-7 w-7 text-[10px]" />
          <span className="w-28 shrink-0 truncate text-[13px] font-medium text-gray-900 dark:text-white">{fromName}</span>
          <span className="min-w-0 flex-1 truncate text-[13px] text-gray-500">{fill(plainBody(e.body || "")).replace(/\s+/g, " ")}</span>
          <span className="shrink-0 text-[11px] text-gray-400">{fmtShort(date)}</span>
        </button>
      );
    }
    return (
      <article key={e.n} className="px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <Avatar name={fromName} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="text-[13px] text-gray-900 dark:text-white">
                <span className="font-semibold">{fromName}</span> <span className="text-gray-500">&lt;{fromLabel}&gt;</span>
              </p>
              <span className="flex items-center gap-2 text-[11px] text-gray-500">
                {fmtLong(date)} <Star className="h-3.5 w-3.5" /> <Reply className="h-3.5 w-3.5" /> <MoreVertical className="h-3.5 w-3.5" />
              </span>
            </div>
            <p className="flex items-center gap-1 text-[11px] text-gray-500">
              to {person.first_name} {person.last_name} <ChevronDown className="h-3 w-3" />
            </p>
          </div>
        </div>
        <div className={cn("mt-4 whitespace-pre-line text-[14px] leading-[1.65] text-gray-900 dark:text-gray-100", device === "desktop" && "sm:pl-12")}>
          {e.body ? <MergeText text={plainBody(e.body)} values={values} opener={person.opener} mark={mark} /> : <span className="text-gray-400">No message yet.</span>}
        </div>
        {e.n > 1 ? (
          <p className={cn("mt-4 text-[11px] text-gray-400", device === "desktop" && "sm:pl-12")}>
            Sent in the same thread, {e.wait_days} day{e.wait_days === 1 ? "" : "s"} after the last email, only if {person.first_name} hasn&apos;t replied.
          </p>
        ) : null}
      </article>
    );
  };

  const readingPane = (
    <div className="flex min-h-0 flex-1 flex-col bg-white dark:bg-[#1f1f1f]">
      <div className="flex items-center gap-4 border-b border-gray-100 px-5 py-2.5 text-gray-500 dark:border-white/10">
        <Archive className="h-4 w-4" /> <Trash2 className="h-4 w-4" /> <span className="h-4 w-px bg-gray-200 dark:bg-white/10" />
        <span className="ml-auto text-[11px]">{at + 1} of {emails.length}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-start gap-2 px-5 pt-5 sm:px-6">
          <h3 className="min-w-0 flex-1 text-[20px] font-normal leading-snug text-gray-950 dark:text-white">{subjectOf(current)}</h3>
          <span className="mt-1 shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600 dark:bg-white/10 dark:text-gray-300">Inbox</span>
        </div>
        <div className="mt-3">
          {thread.map((e) => message(e, e.n === current.n))}
        </div>
        <div className={cn("flex gap-2 px-5 pb-6", device === "desktop" && "sm:pl-[72px]")}>
          <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-gray-300 px-4 text-[13px] text-gray-700 dark:border-white/20 dark:text-gray-200"><Reply className="h-4 w-4" /> Reply</span>
          <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-gray-300 px-4 text-[13px] text-gray-700 dark:border-white/20 dark:text-gray-200"><Forward className="h-4 w-4" /> Forward</span>
        </div>
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-6xl flex-col gap-0 overflow-hidden rounded-[20px] border-0 bg-[#f3f4f1] p-0 dark:bg-[#141414]">
        {/* Controls */}
        <div className="flex flex-wrap items-center gap-3 border-b border-black/[0.06] px-5 py-3 pr-12 dark:border-white/10">
          <DialogTitle className="text-sm font-semibold">Preview as {person.first_name} sees it</DialogTitle>
          <div className="flex flex-wrap gap-1 rounded-full bg-white p-1 dark:bg-white/10">
            {emails.map((e, i) => (
              <button key={e.n} type="button" onClick={() => setAt(i)}
                className={cn("h-7 rounded-full px-3 text-xs font-medium", i === at ? "bg-gray-950 text-white dark:bg-white dark:text-black" : "text-gray-600 hover:text-gray-950 dark:text-gray-300")}>
                Email {e.n} <span className="opacity-60">· day {e.day}</span>
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">
              <input type="checkbox" checked={mark} onChange={(e) => setMark(e.target.checked)} className="accent-[#3f8f43]" /> Highlight what changes per person
            </label>
            <div className="relative">
              <select value={personKey} onChange={(e) => setPersonKey(e.target.value)} aria-label="Sample person"
                className="h-8 cursor-pointer appearance-none rounded-full border border-gray-200 bg-white pl-3 pr-8 text-xs dark:border-white/10 dark:bg-white/10">
                {SAMPLE_PEOPLE.map((p) => (
                  <option key={p.key} value={p.key}>{p.first_name} {p.last_name} · {p.company}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" aria-hidden />
            </div>
            <div className="flex rounded-full bg-white p-1 dark:bg-white/10">
              {([["desktop", Monitor], ["phone", Smartphone]] as const).map(([d, Icon]) => (
                <button key={d} type="button" onClick={() => setDevice(d)} aria-label={d === "desktop" ? "Desktop" : "Phone"}
                  className={cn("flex h-7 w-8 items-center justify-center rounded-full", device === d ? "bg-gray-950 text-white dark:bg-white dark:text-black" : "text-gray-500")}>
                  <Icon className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* The mail client */}
        <div className="min-h-0 flex-1 overflow-auto p-4 sm:p-6">
          {device === "desktop" ? (
            <div className="mx-auto flex h-[64vh] min-h-[460px] flex-col overflow-hidden rounded-xl bg-white shadow-[0_24px_60px_-28px_rgba(15,26,18,0.45)] ring-1 ring-black/[0.06] dark:bg-[#1f1f1f] dark:ring-white/10">
              <div className="flex items-center gap-3 border-b border-gray-100 bg-[#f8f9fa] px-4 py-2.5 dark:border-white/10 dark:bg-[#262626]">
                <span className="flex gap-1.5"><i className="h-3 w-3 rounded-full bg-[#ff5f57]" /><i className="h-3 w-3 rounded-full bg-[#febc2e]" /><i className="h-3 w-3 rounded-full bg-[#28c840]" /></span>
                <span className="mx-auto flex h-7 w-full max-w-md items-center gap-2 rounded-full bg-[#eaf1fb] px-3 text-[12px] text-gray-500 dark:bg-white/10">
                  <Search className="h-3.5 w-3.5" /> Search mail
                </span>
                <Avatar name={`${person.first_name} ${person.last_name}`} className="h-7 w-7 text-[10px]" />
              </div>
              <div className="flex min-h-0 flex-1">
                {/* Inbox list */}
                <aside className="hidden w-[300px] shrink-0 flex-col border-r border-gray-100 bg-[#f8f9fa] md:flex dark:border-white/10 dark:bg-[#1a1a1a]">
                  <p className="flex items-center gap-2 px-4 py-3 text-[13px] font-semibold text-gray-800 dark:text-gray-100">
                    <Inbox className="h-4 w-4" /> Inbox
                  </p>
                  <div className="flex items-start gap-2.5 border-l-[3px] border-[#3f8f43] bg-white px-3.5 py-3 dark:bg-white/5">
                    <Avatar name={fromName} className="h-7 w-7 text-[10px]" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-baseline justify-between gap-2 text-[13px]">
                        <span className="truncate font-semibold text-gray-950 dark:text-white">{fromName}{thread.length > 1 ? <span className="font-normal text-gray-500"> {thread.length}</span> : null}</span>
                        <span className="shrink-0 text-[11px] font-semibold text-gray-700 dark:text-gray-300">{fmtShort(sendDate(current.day))}</span>
                      </p>
                      <p className="truncate text-[12px] font-semibold text-gray-900 dark:text-gray-100">{threadSubject}</p>
                      <p className="truncate text-[12px] text-gray-500">{fill(plainBody(current.body || "")).replace(/\s+/g, " ")}</p>
                    </div>
                  </div>
                  {[
                    ["Calendar", "Weekly sync moved to Thursday", "You were invited to the updated event."],
                    ["Stripe", "Your payout is on its way", "A payout of $4,210.00 is scheduled."],
                    ["Jordan (Design)", "New homepage mockups", "Dropping the latest round here for review."],
                  ].map(([who, subj, snip]) => (
                    <div key={who} className="flex items-start gap-2.5 border-l-[3px] border-transparent px-3.5 py-3 opacity-60">
                      <Avatar name={who} className="h-7 w-7 text-[10px]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] text-gray-800 dark:text-gray-200">{who}</p>
                        <p className="truncate text-[12px] text-gray-700 dark:text-gray-300">{subj}</p>
                        <p className="truncate text-[12px] text-gray-500">{snip}</p>
                      </div>
                    </div>
                  ))}
                </aside>
                {readingPane}
              </div>
            </div>
          ) : (
            <div className="mx-auto w-[380px] max-w-full rounded-[44px] bg-gray-950 p-3 shadow-[0_24px_60px_-28px_rgba(15,26,18,0.6)]">
              <div className="flex h-[640px] max-h-[66vh] flex-col overflow-hidden rounded-[34px] bg-white dark:bg-[#1f1f1f]">
                <div className="flex items-center justify-between px-6 pb-1 pt-3 text-[11px] font-semibold text-gray-900 dark:text-white">
                  <span>9:41</span>
                  <span className="h-5 w-24 rounded-full bg-gray-950" />
                  <span>5G</span>
                </div>
                {readingPane}
              </div>
            </div>
          )}
          <Legend mark={mark} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Legend({ mark }: { mark: boolean }): ReactNode {
  if (!mark) return null;
  return (
    <p className="mx-auto mt-3 flex max-w-6xl flex-wrap items-center justify-center gap-4 text-[11px] text-gray-500">
      <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-sky-200" /> Filled from the person&apos;s details</span>
      <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-violet-200" /> Written by Quill for each person</span>
      <span>Sample person: real ones get their own opener.</span>
    </p>
  );
}
