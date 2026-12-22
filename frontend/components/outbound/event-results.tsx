/**
 * Event campaign · Results (screen 4): how the event campaign is doing before,
 * during and after the event. Runs on mock numbers derived from the event run
 * while the event flow is in UI-first mode.
 */
import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Mail,
  MessageSquare,
  Pause,
  PenLine,
  Search,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ROLE_LABEL, daysToGo } from "@/components/outbound/event-prospecting";
import { cn } from "@/lib/utils";
import type { EventPerson, EventProspectJob, EventSequenceStep } from "@/lib/outbound";

type Phase = "before" | "during" | "after";
type Stage = "booked" | "replied" | "invited" | "queued";

const MEETING_GOAL = 15;

const STAGE_STYLE: Record<Stage, { label: string; className: string }> = {
  booked: { label: "Booked", className: "bg-[#eef8e2] text-[#24552a]" },
  replied: { label: "Replied", className: "bg-amber-50 text-amber-700" },
  invited: { label: "Invited", className: "bg-sky-50 text-sky-700" },
  queued: { label: "Not invited yet", className: "bg-gray-100 text-gray-500" },
};

const REPLIES = [
  "Thu 3pm works, see you at the booth!",
  "Sounds good. Can my colleague join too?",
  "Interested. What does pricing look like for events?",
  "Booth team will be busy, but happy to grab 10 min.",
  "Saw the post, we have the same problem with lead capture.",
  "Can we do day two instead?",
];

const DAY_SLOTS = [8, 8, 8];

function firstDay(date?: string): Date | null {
  if (!date) return null;
  const t = Date.parse(date.replace(/(\d{1,2})\s*[–-]\s*\d{1,2}/, "$1"));
  return Number.isNaN(t) ? null : new Date(t);
}

function fmt(d: Date, opts: Intl.DateTimeFormatOptions) {
  return d.toLocaleDateString("en-GB", opts);
}

function emailFor(p: EventPerson): string {
  const [first = "", last = ""] = (p.name || p.handle).toLowerCase().split(/\s+/);
  const domain = (p.company_guess || "company").toLowerCase().replace(/[^a-z0-9]+/g, "") || "company";
  return `${first}${last ? `.${last[0]}` : ""}@${domain}.com`;
}

/* ---------- pieces ---------- */

function PhaseTabs({ value, onChange }: { value: Phase; onChange: (p: Phase) => void }) {
  return (
    <div className="inline-flex rounded-full border border-gray-200 bg-white p-0.5 dark:border-border dark:bg-card">
      {(["before", "during", "after"] as Phase[]).map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onChange(p)}
          className={cn(
            "h-7 rounded-full px-3 text-xs font-medium capitalize transition-colors",
            value === p ? "bg-[#0f1a12] text-white dark:bg-white dark:text-gray-900" : "text-gray-500 hover:text-gray-900",
          )}
        >
          {p}
        </button>
      ))}
    </div>
  );
}

function StatTile({ label, value, sub, accent }: { label: string; value: number; sub: string; accent?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-xl border p-3",
        accent ? "border-[#3f8f43]/30 bg-[#f6fbef] dark:bg-[#3f8f43]/10" : "border-gray-200/80 bg-white dark:border-border dark:bg-card",
      )}
    >
      <p className="text-[11px] font-medium text-gray-500">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", value ? "text-gray-950 dark:text-foreground" : "text-gray-300")}>{value}</p>
      <p className="mt-1 border-t border-gray-100 pt-1.5 font-mono text-[10px] text-gray-400 dark:border-border">{sub}</p>
    </div>
  );
}

const STEP_TINTS = [
  "border-[#3f8f43]/30 bg-[#f6fbef]",
  "border-amber-200 bg-amber-50/60",
  "border-sky-200 bg-sky-50/60",
  "border-rose-200 bg-rose-50/60",
];

/* ---------- page ---------- */

export function EventResults({
  job,
  selectedGroups,
  sequence,
  campaignName,
  onBack,
}: {
  job: EventProspectJob;
  selectedGroups: string[];
  sequence: EventSequenceStep[];
  campaignName: string;
  onBack: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("before");
  const [filter, setFilter] = useState<Stage | "all">("all");
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [paused, setPaused] = useState(false);

  const days = daysToGo(job.event_date);
  const start = firstDay(job.event_date);
  const where = job.booth && (job.event_role === "exhibiting" || job.event_role === "sponsoring") ? `booth ${job.booth}` : "the event";

  // Mock funnel from the people picked in "Who to meet".
  const people = useMemo(() => (job.people ?? []).filter((p) => selectedGroups.includes(p.group)), [job.people, selectedGroups]);
  const found = people.length;
  const invited = Math.round(found * 0.4);
  const replied = Math.round(invited * 0.14);
  const booked = Math.min(Math.round(replied * 0.5), MEETING_GOAL);
  const companies = new Set(people.map((p) => (p.company_guess || "").toLowerCase()).filter(Boolean)).size;
  const metAtBooth = phase === "before" ? 0 : Math.round(booked * 0.8);
  const followedUp = phase === "after" ? metAtBooth : 0;
  const deals = phase === "after" ? Math.round(metAtBooth / 3) : 0;

  const rows = useMemo(
    () =>
      people.map((p, i) => {
        const stage: Stage = i < booked ? "booked" : i < replied ? "replied" : i < invited ? "invited" : "queued";
        return { p, stage, reply: stage === "booked" || stage === "replied" ? REPLIES[i % REPLIES.length] : "", email: emailFor(p) };
      }),
    [people, booked, replied, invited],
  );
  const counts: Record<Stage | "all", number> = {
    all: rows.length,
    booked,
    replied: replied - booked,
    invited: invited - replied,
    queued: rows.length - invited,
  };
  const q = search.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (filter === "all" || r.stage === filter) &&
      (!q || r.p.name.toLowerCase().includes(q) || (r.p.company_guess || "").toLowerCase().includes(q) || r.p.headline.toLowerCase().includes(q)),
  );
  const shown = showAll ? visible : visible.slice(0, 6);

  const dayLabels = [0, 1, 2].map((i) =>
    start ? fmt(new Date(start.getTime() + i * 86_400_000), { day: "numeric", month: "short" }) : `Day ${i + 1}`,
  );
  const perDay = [Math.ceil(booked / 2), Math.ceil((booked - Math.ceil(booked / 2)) / 1.5), 0];
  perDay[2] = Math.max(0, booked - perDay[0] - perDay[1]);
  const openSlots = DAY_SLOTS.reduce((n, s) => n + s, 0) - booked;

  const seqCards = [
    { when: "3 weeks before", title: sequence[0]?.subject || "Invite to meet", meta: `${invited} sent`, done: true },
    { when: "1 week before", title: "Book a demo slot", meta: start ? `Sends ${fmt(new Date(start.getTime() - 7 * 86_400_000), { day: "numeric", month: "short" })}` : "Sends a week before", done: phase !== "before" },
    { when: "During", title: `Reminder: ${where}`, meta: "During the event", done: phase === "after" },
    { when: "After", title: "Follow-ups", meta: `${Math.max(1, sequence.length - 1)} emails`, done: false },
  ];
  const activeStep = phase === "before" ? 1 : phase === "during" ? 2 : 3;

  const hero = {
    before: {
      pill: "Running · before the event",
      title: `${booked} demo${booked === 1 ? "" : "s"} booked at ${where}`,
      body: `${invited} people emailed so far. Next, everyone who hasn't replied gets a "book a demo slot" email a week before the event.`,
    },
    during: {
      pill: "Live · at the event",
      title: `${metAtBooth} of ${booked} meetings held so far`,
      body: `Relay sends a short reminder an hour before each slot. Walk-ups you log at ${where} join the follow-ups.`,
    },
    after: {
      pill: "Following up · after the event",
      title: `${followedUp} people in follow-up, ${deals} deal${deals === 1 ? "" : "s"} opened`,
      body: "Quill writes each follow-up around what you talked about. Anyone you didn't meet gets a recording of the demo.",
    },
  }[phase];

  const mock = (what: string) => toast(`Mock: ${what}`);

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-6">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900">
        <ArrowLeft className="h-3.5 w-3.5" /> All campaigns
      </button>

      {/* Event header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0f1a12] text-[#c8f04a]">
            <CalendarDays className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-gray-950 dark:text-foreground">{campaignName || job.event_name}</p>
            <p className="text-xs text-muted-foreground">
              {[job.event_date, job.event_location, `${ROLE_LABEL[job.event_role]}${job.booth ? ` at ${job.booth}` : ""}`].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <PhaseTabs value={phase} onChange={setPhase} />
          {days !== null ? (
            <span className="flex flex-col items-center rounded-xl bg-[#c8f04a] px-3 py-1 text-[#0f1a12]">
              <span className="text-lg font-bold leading-none tabular-nums">{days}</span>
              <span className="text-[9px] font-semibold uppercase tracking-wide">days to go</span>
            </span>
          ) : null}
        </div>
      </div>

      {/* Hero + meetings */}
      <div className="flex flex-wrap items-stretch gap-4 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-[3_1_520px] [&>*:last-child]:min-w-0 [&>*:last-child]:flex-[1_1_300px]">
        <div className="rounded-2xl border border-gray-200/80 bg-white p-6 dark:border-border dark:bg-card">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium",
              paused ? "bg-gray-100 text-gray-600" : "bg-[#eef8e2] text-[#24552a]",
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", paused ? "bg-gray-400" : "bg-[#3f8f43]")} />
            {paused ? "Paused" : hero.pill}
          </span>
          <h1 className="mt-3 text-[28px] font-semibold leading-tight tracking-[-0.02em] text-gray-950 dark:text-foreground">{hero.title}</h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">{hero.body}</p>
          <div className="mt-4 flex flex-wrap gap-4 text-xs text-gray-500">
            <button type="button" className="inline-flex items-center gap-1 hover:text-gray-900" onClick={() => setPaused((v) => !v)}>
              <Pause className="h-3.5 w-3.5" /> {paused ? "Resume campaign" : "Pause campaign"}
            </button>
            <button type="button" className="inline-flex items-center gap-1 hover:text-gray-900" onClick={() => mock("opens the sequence editor")}>
              <PenLine className="h-3.5 w-3.5" /> Edit sequence
            </button>
            <button type="button" className="inline-flex items-center gap-1 hover:text-gray-900" onClick={() => mock("opens the event timeline")}>
              <Clock className="h-3.5 w-3.5" /> Event timeline
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-[#0f1a12] p-5 text-white">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-white/50">Booth demos</p>
          <p className="mt-1 text-sm text-white/70">
            <span className="text-3xl font-semibold tabular-nums text-white">{booked}</span> / {MEETING_GOAL} meetings
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-[#c8f04a]" style={{ width: `${Math.round((booked / MEETING_GOAL) * 100)}%` }} />
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-white/5 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-medium">Next demo: {dayLabels[0]}</p>
              <p className="truncate text-[11px] text-white/60">{rows[0]?.p.name ?? "—"} · {rows[0]?.p.company_guess ?? ""}</p>
            </div>
            <button type="button" onClick={() => mock("opens the meeting")} className="inline-flex shrink-0 items-center text-[11px] text-white/70 hover:text-white">
              Preview <ChevronRight className="h-3 w-3" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => mock("opens the booth schedule")}
            className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#c8f04a] text-sm font-semibold text-[#0f1a12] hover:bg-[#d4f56a]"
          >
            <CalendarDays className="h-4 w-4" /> Open booth schedule
          </button>
          <button type="button" onClick={() => mock("shares the schedule with your booth team")} className="mt-2 flex w-full items-center justify-center gap-1 text-[11px] text-white/60 hover:text-white">
            <Users className="h-3 w-3" /> Share with booth team
          </button>
        </div>
      </div>

      {/* Event sequence */}
      <div className="rounded-2xl border border-gray-200/80 bg-white p-5 dark:border-border dark:bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-foreground">
            <Mail className="h-4 w-4" /> Event sequence
            <span className="rounded-full bg-[#eef8e2] px-2 py-0.5 text-[10px] font-medium text-[#24552a]">Approved by you · written by Quill</span>
          </p>
          <button type="button" onClick={() => mock("opens the sequence editor")} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900">
            <PenLine className="h-3.5 w-3.5" /> Edit sequence
          </button>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {seqCards.map((c, i) => (
            <div key={c.when} className={cn("rounded-xl border p-3", STEP_TINTS[i], i === activeStep && "ring-2 ring-[#3f8f43]/30")}>
              <p className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                {c.when}
                {c.done ? <Check className="h-3 w-3 text-[#3f8f43]" /> : null}
              </p>
              <p className="mt-1 line-clamp-2 text-[13px] font-semibold text-gray-900">{c.title}</p>
              <p className="mt-1 text-[11px] text-gray-500">{c.meta}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full bg-[#3f8f43]" style={{ width: `${(activeStep / 4) * 100}%` }} />
          </div>
          <span className="text-[11px] text-gray-500">
            Step {activeStep} of 4 · {seqCards[activeStep - 1].title}
          </span>
        </div>
      </div>

      {/* Results so far */}
      <div className="rounded-2xl border border-gray-200/80 bg-white p-5 dark:border-border dark:bg-card">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Results so far</p>
          <button type="button" onClick={() => mock("exports the results as CSV")} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900">
            <Download className="h-3.5 w-3.5" /> Export
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
          <StatTile label="Found" value={found} sub={`at ${companies} companies`} />
          <StatTile label="Invited" value={invited} sub={`${found ? Math.round((invited / found) * 100) : 0}% of found`} />
          <StatTile label="Replied" value={replied} sub={`${invited ? Math.round((replied / invited) * 100) : 0}% of invited`} />
          <StatTile label="Booked" value={booked} sub={`${replied ? Math.round((booked / replied) * 100) : 0}% of replied`} accent />
          <StatTile label="Met at booth" value={metAtBooth} sub="at the event" />
          <StatTile label="Followed up" value={followedUp} sub="after the event" />
          <StatTile label="Deals" value={deals} sub="after the event" />
        </div>
      </div>

      {/* Recommendations + booth schedule */}
      <div className="flex flex-wrap items-stretch gap-4 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-[3_1_520px] [&>*:last-child]:min-w-0 [&>*:last-child]:flex-[1_1_300px]">
        <div className="rounded-2xl border border-gray-200/80 bg-white p-5 dark:border-border dark:bg-card">
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-foreground">
            <Sparkles className="h-4 w-4 text-[#3f8f43]" /> Atlas recommends
            <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">3</span>
          </p>
          <ul className="mt-3 space-y-2">
            {[
              {
                icon: UserPlus,
                title: `Invite ${Math.max(10, found - invited > 40 ? 40 : found - invited)} more people who haven't heard from you`,
                body: "They posted about the event this week and match your top group.",
                action: "Add",
              },
              {
                icon: Users,
                title: `Add a second rep at ${where}`,
                body: `${dayLabels[0]} is almost full. A second rep doubles the demo slots.`,
                action: "Add rep",
              },
              {
                icon: MessageSquare,
                title: `Answer ${Math.max(1, replied - booked)} replies waiting for you`,
                body: "They asked about pricing or a different time. Echo drafted answers.",
                action: "Review",
              },
            ].map((r) => (
              <li key={r.title} className="flex items-start gap-3 rounded-xl border border-gray-100 p-3 dark:border-border">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eef8e2] text-[#2f6b35]">
                  <r.icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-gray-900 dark:text-foreground">{r.title}</p>
                  <p className="text-xs text-muted-foreground">{r.body}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => mock(r.title.toLowerCase())}>
                  {r.action}
                </Button>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-gray-200/80 bg-white p-5 dark:border-border dark:bg-card">
          <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Booth schedule</p>
          <p className="text-xs text-muted-foreground">Demo slots you&apos;ve opened, and how full they are.</p>
          <dl className="mt-3 divide-y divide-gray-100 text-xs dark:divide-border">
            {dayLabels.map((d, i) => (
              <div key={d} className="flex items-center justify-between py-2">
                <dt className="text-gray-600">Slots on {d}</dt>
                <dd className="flex items-center gap-2">
                  <span className="tabular-nums text-gray-900 dark:text-foreground">
                    {perDay[i]} of {DAY_SLOTS[i]}
                  </span>
                  <span className={cn("rounded-full px-1.5 py-0.5 text-[10px]", perDay[i] ? "bg-[#eef8e2] text-[#24552a]" : "bg-gray-100 text-gray-500")}>
                    booked
                  </span>
                </dd>
              </div>
            ))}
            <div className="flex justify-between py-2">
              <dt className="text-gray-600">Open slots</dt>
              <dd className="tabular-nums text-gray-900 dark:text-foreground">{openSlots}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-gray-600">Meetings goal</dt>
              <dd className="tabular-nums text-gray-900 dark:text-foreground">{MEETING_GOAL}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-gray-600">Still to invite</dt>
              <dd className="tabular-nums text-gray-900 dark:text-foreground">{found - invited}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Prospects */}
      <div className="rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card">
        <div className="flex flex-wrap items-end justify-between gap-3 p-5 pb-3">
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Prospects</p>
            <p className="text-xs text-muted-foreground">Everyone picked for this event, and where they are.</p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search people, company or title"
              aria-label="Search prospects"
              className="h-8 w-60 rounded-lg border border-gray-200 bg-white pl-8 pr-3 text-xs outline-none focus:border-gray-400 dark:border-border dark:bg-background"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 px-5 pb-3">
          {(["all", "queued", "invited", "replied", "booked"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                filter === f ? "border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900" : "border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-border",
              )}
            >
              {f === "all" ? "All" : STAGE_STYLE[f].label}
              <span className="tabular-nums opacity-60">{counts[f]}</span>
            </button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-y border-gray-100 bg-gray-50/60 text-[10px] uppercase tracking-wide text-gray-400 dark:border-border dark:bg-background/40">
              <tr>
                <th className="px-5 py-2 font-medium">Prospect</th>
                <th className="px-3 py-2 font-medium">Company</th>
                <th className="px-3 py-2 font-medium">Email</th>
                <th className="px-3 py-2 font-medium">Stage</th>
                <th className="px-5 py-2 text-right font-medium">Group</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-border">
              {shown.map(({ p, stage, reply, email }) => {
                const initials = p.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2);
                const group = job.groups.find((g) => g.id === p.group);
                return (
                  <tr key={p.id} className="align-top">
                    <td className="px-5 py-3">
                      <div className="flex items-start gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[10px] font-semibold text-gray-600">{initials}</span>
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900 dark:text-foreground">{p.name}</p>
                          <p className="text-xs text-muted-foreground">{p.headline.split(" at ")[0]}</p>
                          {reply ? (
                            <p className="mt-1.5 inline-flex max-w-[260px] items-start gap-1 rounded-lg bg-gray-50 px-2 py-1 text-[11px] text-gray-600 dark:bg-muted">
                              <MessageSquare className="mt-px h-3 w-3 shrink-0" /> &ldquo;{reply}&rdquo;
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs text-gray-700 dark:text-foreground">{p.company_guess}</td>
                    <td className="px-3 py-3 font-mono text-[11px] text-gray-500">{stage === "queued" ? "—" : email}</td>
                    <td className="px-3 py-3">
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium", STAGE_STYLE[stage].className)}>
                        {STAGE_STYLE[stage].label}
                        {stage === "booked" ? ` · ${dayLabels[p.id % 2]}` : ""}
                      </span>
                    </td>
                    <td className="max-w-[180px] truncate px-5 py-3 text-right text-[11px] text-gray-500">{group?.name}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {visible.length > 6 ? (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="flex w-full items-center justify-center gap-1 border-t border-gray-100 py-3 text-xs font-medium text-gray-600 hover:bg-gray-50 dark:border-border"
          >
            {showAll ? "Show less" : `Show ${visible.length - 6} more`}
          </button>
        ) : !visible.length ? (
          <p className="border-t border-gray-100 py-6 text-center text-xs text-muted-foreground dark:border-border">Nobody here yet.</p>
        ) : null}
      </div>

      <p className="flex items-center justify-center gap-1 pb-4 text-[11px] text-gray-400">
        <Eye className="h-3 w-3" /> Mock data for the UI. Numbers are examples.
      </p>
    </div>
  );
}
