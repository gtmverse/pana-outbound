/**
 * The event branch of "Set up an autopilot campaign":
 * 1 Who to meet → 2 Event sequence → 3 Launch.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  Circle,
  GitBranch,
  Link2,
  Loader2,
  Mail,
  MessageSquare,
  PenLine,
  Plus,
  RefreshCw,
  Rocket,
  Sparkles,
} from "lucide-react";
import { AgentStack } from "@/components/outbound/agents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BudgetFields, Panel } from "@/components/outbound/outbound-ui";
import {
  EventHashtagsCard,
  ROLE_LABEL,
  daysToGo,
  WhoToMeet,
  WhoYoullMeet,
  isWorking,
  useEventJob,
} from "@/components/outbound/event-prospecting";
import {
  MOCK_EVENT_FLOW,
  MOCK_MAILBOXES,
  SAMPLE_EVENT_ID,
  isSetupMissing,
  mockEventFromInput,
  sampleEventJob,
  eventPlan,
  planToSteps,
  type EventPlanEmail,
  type PlanPhase,
  updatedSampleJob,
  wait,
} from "@/components/outbound/event-sample";
import { EventResults } from "@/components/outbound/event-results";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import {
  EMPTY_BUDGET,
  errorMessage,
  outbound,
  type CampaignBudget,
  type CampaignMode,
  type EventProspectJob,
  type EventRole,
  type EventSequenceStep,
  type EventStartInput,
} from "@/lib/outbound";

type StartPhase = "reading" | "suggesting" | "starting" | "grouping";

const ROLE_GOAL: Record<EventRole, string> = {
  exhibiting: "demos at your booth",
  sponsoring: "meetings at your stand",
  speaking: "chats around your session",
  attending: "meetings at the event",
};

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function withScheme(value: string): string {
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/** Reading the page, then the LinkedIn search and grouping. */
function SearchProgress({ phase, job }: { phase: StartPhase | null; job: EventProspectJob | null }) {
  const search = job?.steps.find((s) => s.key === "search");
  const group = job?.steps.find((s) => s.key === "group");
  const rows: { label: string; status: string; detail?: string }[] = [
    { label: "Reading the event", status: phase === "reading" || phase === "suggesting" ? "running" : "done", detail: phase === "suggesting" ? "Picking the hashtags people use for it" : undefined },
    {
      label: "Finding people posting about it on LinkedIn",
      status: phase === "starting" ? "running" : phase === "grouping" ? "done" : job ? (search?.status ?? "pending") : "pending",
      detail: phase === "grouping" ? undefined : search?.detail,
    },
    { label: "Picking who to meet", status: phase === "grouping" ? "running" : (group?.status ?? "pending"), detail: group?.detail },
  ];
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-gray-200/80 bg-white p-6 dark:border-border dark:bg-card">
      <p className="text-base font-semibold text-gray-950 dark:text-foreground">Atlas is on it</p>
      <p className="mt-0.5 text-sm text-muted-foreground">This takes a few minutes. You can leave this page open.</p>
      <ul className="mt-4 space-y-3">
        {rows.map((r) => (
          <li key={r.label} className="flex items-start gap-3">
            <span className="mt-0.5">
              {r.status === "done" ? (
                <Check className="h-4 w-4 text-emerald-600" />
              ) : r.status === "running" ? (
                <Loader2 className="h-4 w-4 animate-spin text-gray-700 dark:text-foreground" />
              ) : (
                <Circle className="h-4 w-4 text-gray-300" />
              )}
            </span>
            <div className="min-w-0">
              <p className={cn("text-sm", r.status === "pending" ? "text-gray-400" : "text-gray-900 dark:text-foreground")}>{r.label}</p>
              {r.detail ? <p className="text-xs text-muted-foreground">{r.detail}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

type EventStepId = "who" | "sequence" | "launch";

const EVENT_STEPS: { id: EventStepId; label: string }[] = [
  { id: "who", label: "Who to meet" },
  { id: "sequence", label: "Event sequence" },
  { id: "launch", label: "Launch" },
];

function EventStepper({ current, onSelect }: { current: EventStepId; onSelect: (s: EventStepId) => void }) {
  const idx = EVENT_STEPS.findIndex((s) => s.id === current);
  return (
    <ol className="flex flex-wrap items-center gap-2 text-xs">
      {EVENT_STEPS.map((s, i) => {
        const done = i < idx;
        const content = (
          <>
            <span
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold",
                done && "border-primary bg-primary text-primary-foreground",
                i === idx && "border-primary text-primary",
                i > idx && "border-gray-200 text-gray-400",
              )}
            >
              {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className={cn("font-medium", i === idx ? "text-gray-900 dark:text-foreground" : "text-gray-500")}>{s.label}</span>
          </>
        );
        return (
          <li key={s.id} className="flex items-center gap-2">
            {done ? (
              <button type="button" onClick={() => onSelect(s.id)} className="flex items-center gap-2" aria-label={`Go back to ${s.label}`}>
                {content}
              </button>
            ) : (
              <span className="flex items-center gap-2" aria-current={i === idx ? "step" : undefined}>
                {content}
              </span>
            )}
            {i < EVENT_STEPS.length - 1 ? <span className="mx-1 h-px w-6 bg-gray-200" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

const PLAN_PHASES: { id: PlanPhase; label: string; tint: string; dot: string }[] = [
  { id: "before", label: "Before", tint: "border-amber-200/70 bg-amber-50/50 dark:border-amber-900/40 dark:bg-amber-950/10", dot: "bg-amber-500" },
  { id: "during", label: "During", tint: "border-[#3f8f43]/25 bg-[#f6fbef] dark:bg-[#3f8f43]/10", dot: "bg-[#3f8f43]" },
  { id: "after", label: "After", tint: "border-rose-200/70 bg-rose-50/50 dark:border-rose-900/40 dark:bg-rose-950/10", dot: "bg-rose-500" },
];

type StepKind = "check" | "email" | "linkedin";

/** The sequence once Quill is done: email for connected prospects, LinkedIn for the rest. */
const FINAL_STEPS: { kind: StepKind; label: string; muted?: boolean; hint: string }[] = [
  { kind: "check", label: "LinkedIn check", hint: "Checks whether the prospect is already a LinkedIn connection" },
  { kind: "email", label: "Email · day 1", hint: "Connected prospects get the email" },
  { kind: "linkedin", label: "Connection request", muted: true, hint: "Prospects who aren't connected get a connection request" },
  { kind: "linkedin", label: "LinkedIn message", muted: true, hint: "Then a LinkedIn message once they accept" },
];

type SeqStep = { kind: StepKind; label: string; muted?: boolean; hint: string };
type SeqSummary = { steps: SeqStep[]; subtitle: string; footer: string; short: string };

/** What the collapsed sequence card shows: the sample's email + LinkedIn steps, or the emails Quill wrote. */
function sequenceSummary(plan: EventPlanEmail[], sample: boolean): SeqSummary {
  if (sample) {
    return {
      steps: FINAL_STEPS,
      subtitle: `Quill wrote ${FINAL_STEPS.length} steps across email and LinkedIn. Each one is personal to the prospect.`,
      footer: "Connected prospects get the email; the rest get a connection request, then a message. Any reply stops it.",
      short: `${FINAL_STEPS.length} steps · email + LinkedIn`,
    };
  }
  let day = 1;
  const steps = planToSteps(plan).map((st, i) => {
    if (i > 0) day += st.delay_days;
    return { kind: "email" as const, label: i === 0 ? "Email · day 1" : `Follow-up · day ${day}`, hint: st.subject || plan[i]?.description || "" };
  });
  return {
    steps,
    subtitle: `Quill wrote ${steps.length} email${steps.length === 1 ? "" : "s"} around the event. Each one is personal to the prospect.`,
    footer: "Anyone who replies leaves the sequence. Echo answers and books the meeting.",
    short: `${steps.length} email${steps.length === 1 ? "" : "s"}`,
  };
}

function StepIcon({ kind, muted }: { kind: StepKind; muted?: boolean }) {
  if (kind === "check") return <GitBranch className={cn("h-3.5 w-3.5", muted ? "text-gray-400" : "text-[#3f8f43]")} />;
  if (kind === "email") {
    return (
      <svg viewBox="0 0 24 18" className={cn("h-3.5 w-[18px]", muted && "opacity-40")} aria-hidden="true">
        <path d="M1.6 18h3.8V8.7L0 4.6v11.8C0 17.3.7 18 1.6 18z" fill="#4285F4" />
        <path d="M18.6 18h3.8c.9 0 1.6-.7 1.6-1.6V4.6l-5.4 4.1V18z" fill="#34A853" />
        <path d="M18.6 1.6v7.1L24 4.6V2.4c0-2-2.3-3.1-3.8-1.9l-1.6 1.1z" fill="#FBBC04" />
        <path d="M5.4 8.7V1.6L12 6.5l6.6-4.9v7.1L12 13.6 5.4 8.7z" fill="#EA4335" />
        <path d="M0 2.4v2.2l5.4 4.1V1.6L3.8.5C2.3-.7 0 .4 0 2.4z" fill="#C5221F" />
      </svg>
    );
  }
  return (
    <span
      className={cn(
        "flex h-3.5 w-3.5 items-center justify-center rounded-[3px] text-[8px] font-bold leading-none text-white",
        muted ? "bg-[#0a66c2]/40" : "bg-[#0a66c2]",
      )}
      aria-hidden="true"
    >
      in
    </span>
  );
}

/** Section number badge, as on the launch page cards. */
function SectionNumber({ n }: { n: number }) {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-xs font-semibold text-gray-500 dark:bg-muted">
      {n}
    </span>
  );
}


/**
 * Sequence card. While Quill writes, the detailed before/during/after list fills
 * in email by email; once done it collapses to a row of steps. "Edit sequence"
 * opens the detailed list again.
 */
function SequenceSection({
  n,
  plan,
  setPlan,
  writing,
  onRewrite,
  seq,
}: {
  n: number;
  plan: EventPlanEmail[];
  setPlan: (fn: (p: EventPlanEmail[]) => EventPlanEmail[]) => void;
  writing: boolean;
  onRewrite: () => void;
  seq: SeqSummary;
}) {
  const [editing, setEditing] = useState(false);
  const [openEmails, setOpenEmails] = useState<string[]>([]);
  const detailed = writing || editing;

  return (
    <div className="rounded-2xl border border-gray-200/80 bg-white p-5 dark:border-border dark:bg-card">
      <div className="flex items-start gap-3">
        <SectionNumber n={n} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Sequence</p>
          <p className="text-xs text-muted-foreground">
            {writing
              ? "Quill is timing each email around the event…"
              : seq.subtitle}
          </p>
        </div>
        {!writing ? (
          <div className="flex gap-1.5">
            {editing ? (
              <Button size="sm" variant="ghost" onClick={onRewrite} title="Rewrite the plan">
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditing((v) => !v);
                setOpenEmails([]);
              }}
            >
              {editing ? <Check className="h-3.5 w-3.5" /> : <PenLine className="h-3.5 w-3.5" />}
              {editing ? "Done" : "Edit sequence"}
            </Button>
          </div>
        ) : null}
      </div>

      {!detailed ? (
        /* Compact: the final steps in a row */
        <div className="mt-4 rounded-xl bg-[#f3f8ee] p-4 dark:bg-[#3f8f43]/10">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
            {seq.steps.map((st, i) => (
              <span key={st.label} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  title={st.hint}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
                    st.muted
                      ? "border-white/70 bg-white/40 text-gray-400 hover:bg-white/70 dark:border-border dark:bg-card/40"
                      : "border-white bg-white text-gray-900 shadow-[0_1px_2px_rgba(16,24,16,0.06)] hover:border-gray-200 dark:border-border dark:bg-card dark:text-foreground",
                  )}
                >
                  <StepIcon kind={st.kind} muted={st.muted} />
                  {i + 1} · {st.label}
                </button>
                {i < seq.steps.length - 1 ? (
                  <ChevronRight className={cn("h-3.5 w-3.5", seq.steps[i + 1].muted ? "text-gray-300" : "text-gray-500")} />
                ) : null}
              </span>
            ))}
          </div>
          <p className="mt-3 text-[13px] text-gray-600 dark:text-muted-foreground">
            {seq.footer}
          </p>
        </div>
      ) : (
        /* Detailed: before / during / after, filling in while Quill writes */
        <>
          <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-[#f6fbef] px-3 py-2 text-xs text-[#24552a] dark:bg-[#3f8f43]/10 dark:text-[#c8f04a]">
            {writing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Timed automatically from your event dates and booth number.
          </p>
          <div className="mt-4 space-y-3">
            {PLAN_PHASES.map(({ id, label, tint, dot }) => {
              const emails = plan.filter((e) => e.phase === id);
              const pending = writing && !emails.length;
              if (!writing && !emails.length) return null;
              return (
                <div key={id} className={cn("rounded-xl border p-2 transition-opacity", tint, pending && "opacity-50")}>
                  <p className="flex items-center gap-2 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                    <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />
                    {label}
                    <span className="font-normal normal-case tracking-normal text-gray-400">
                      {pending ? "writing…" : `${emails.length} email${emails.length === 1 ? "" : "s"}`}
                    </span>
                  </p>
                  <div className="space-y-1.5">
                    {emails.map((e) => {
                      const open = !writing && openEmails.includes(e.id);
                      const update = (patch: Partial<EventPlanEmail>) =>
                        setPlan((p) => p.map((x) => (x.id === e.id ? { ...x, ...patch } : x)));
                      return (
                        <div
                          key={e.id}
                          className="rounded-lg border border-white bg-white shadow-[0_1px_2px_rgba(16,24,16,0.04)] motion-safe:animate-[seqIn_.35s_ease-out] dark:border-border dark:bg-card"
                        >
                          <button
                            type="button"
                            disabled={writing}
                            onClick={() => setOpenEmails((ids) => (open ? ids.filter((x) => x !== e.id) : [...ids, e.id]))}
                            className="flex w-full items-start gap-3 px-3 py-2.5 text-left"
                            aria-expanded={open}
                          >
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-50 text-gray-600 dark:bg-muted">
                              <Mail className="h-3.5 w-3.5" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="text-[13px] font-semibold text-gray-900 dark:text-foreground">{e.title}</span>
                                <span className="font-mono text-[10px] uppercase text-gray-400">{e.timing}</span>
                              </span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">{e.description}</span>
                            </span>
                            {!writing ? (
                              <ChevronRight className={cn("mt-1.5 h-4 w-4 shrink-0 text-gray-400 transition-transform", open && "rotate-90")} />
                            ) : (
                              <Check className="mt-1.5 h-4 w-4 shrink-0 text-[#3f8f43]" />
                            )}
                          </button>
                          {open ? (
                            <div className="space-y-2 border-t border-gray-100 px-3 py-3 dark:border-border">
                              <Input
                                aria-label={`Subject of ${e.title}`}
                                value={e.subject}
                                placeholder="Leave blank to reply in the same thread"
                                onChange={(ev) => update({ subject: ev.target.value })}
                              />
                              <Textarea aria-label={`Body of ${e.title}`} rows={5} value={e.body} onChange={(ev) => update({ body: ev.target.value })} />
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    {pending ? (
                      <div className="flex items-center gap-2 rounded-lg bg-white/60 px-3 py-3 text-xs text-gray-400 dark:bg-card/60">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Quill is writing…
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <MessageSquare className="h-3.5 w-3.5" /> Anyone who replies leaves the sequence. Echo answers and books the meeting.
            </p>
          </div>
        </>
      )}
      <style jsx global>{`
        @keyframes seqIn {
          from {
            opacity: 0;
            transform: translateY(4px);
          }
          to {
            opacity: 1;
            transform: none;
          }
        }
      `}</style>
    </div>
  );
}

export function EventCampaignSetup({
  workspaceId,
  initialJobId,
  initialGroups,
  initialUrl,
  onBack,
}: {
  workspaceId: string;
  initialJobId?: string;
  /** Event page from the home screen: read it and search right away. */
  initialUrl?: string;
  initialGroups?: string[];
  onBack: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<EventStepId>("who");
  const [jobId, setJobId] = useState<string | null>(initialJobId ?? null);
  const isSample = jobId === SAMPLE_EVENT_ID;
  const [sampleJob, setSampleJob] = useState(() => sampleEventJob());
  const { data: fetchedJob, error: fetchError, mutate: mutateJob } = useEventJob(workspaceId, isSample ? null : jobId);
  const job = isSample ? sampleJob : fetchedJob;
  const jobError = isSample ? undefined : fetchError;

  // Recent runs to reuse instead of searching again.
  const { data: jobsData } = useSWR(
    !jobId && !MOCK_EVENT_FLOW ? ["outbound-event-jobs", workspaceId] : null,
    () => outbound.listEventJobs(workspaceId),
    { shouldRetryOnError: false },
  );
  const reusable = (jobsData?.results ?? []).filter((j) => (j.status === "ready" || j.status === "done") && j.groups.length);
  const busy = (jobsData?.results ?? []).some(isWorking);

  // Start: event page or name -> read / hashtags -> LinkedIn search.
  const [phase, setPhase] = useState<StartPhase | null>(null);
  const [query, setQuery] = useState(initialUrl ?? "");
  const autoStarted = useRef(false);

  /** Mock mode: plays the progress steps, then shows the sample run. No API calls. */
  const mockSearch = async (value: string) => {
    const event = mockEventFromInput(value);
    setPhase("reading");
    await wait(1200);
    setPhase("suggesting");
    await wait(800);
    setPhase("starting");
    await wait(1600);
    setPhase("grouping");
    await wait(1200);
    setSampleJob(sampleEventJob(event));
    setEditsFor(null);
    setGroupsFor(null);
    setJobId(SAMPLE_EVENT_ID);
    setPhase(null);
  };

  const launchSearch = async (input: string) => {
    const value = input.trim();
    if (!value) return;
    if (MOCK_EVENT_FLOW) return mockSearch(value);
    const isUrl = value.includes(".") && !/\s/.test(value);
    try {
      let details: EventStartInput;
      if (isUrl) {
        setPhase("reading");
        const url = withScheme(value);
        try {
          details = await outbound.readEventPage(workspaceId, url);
        } catch (err) {
          const message = errorMessage(err, "");
          if (isSetupMissing(message)) throw err;
          toast.error(message || "Couldn't read that page. Searching by its address instead.");
          details = { event_name: hostOf(url), event_url: url, hashtags: [] };
        }
        if (!details.event_name) details.event_name = hostOf(url);
      } else {
        details = { event_name: value, hashtags: [] };
      }
      if (!details.hashtags.length) {
        setPhase("suggesting");
        details.hashtags = (await outbound.suggestEventHashtags(workspaceId, details)).hashtags;
      }
      if (!details.hashtags.length) {
        toast.error("Atlas couldn't find hashtags for this event. Try its exact name.");
        return;
      }
      setPhase("starting");
      const started = await outbound.startEventJob(workspaceId, details);
      setJobId(started.id);
    } catch (err) {
      const message = errorMessage(err, "Could not start the search.");
      if (MOCK_EVENT_FLOW && isSetupMissing(message)) {
        toast(`${message} Showing a sample instead.`, { duration: 6000 });
        setJobId(SAMPLE_EVENT_ID);
      } else {
        toast.error(isSetupMissing(message) ? `Not set up on the server yet: ${message}` : message, { duration: 8000 });
      }
    } finally {
      setPhase(null);
    }
  };

  useEffect(() => {
    if (initialUrl && !initialJobId && !autoStarted.current) {
      autoStarted.current = true;
      void launchSearch(initialUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hashtags and role can be changed on the results; changing them means searching again.
  const [tags, setTags] = useState<string[]>([]);
  const [role, setRole] = useState<EventRole>("attending");
  const [booth, setBooth] = useState("");
  const [editsFor, setEditsFor] = useState<string | null>(null);
  useEffect(() => {
    if (job && editsFor !== job.id) {
      setTags(job.hashtags);
      setRole(job.event_role);
      setBooth(job.booth || "");
      setEditsFor(job.id);
    }
  }, [job, editsFor]);
  const tagsChanged = Boolean(job) && tags.map((t) => t.toLowerCase()).join(",") !== (job?.hashtags ?? []).map((t) => t.toLowerCase()).join(",");
  const dirty = tagsChanged || (Boolean(job) && (role !== job?.event_role || booth.trim() !== (job?.booth || "")));
  const [researching, setResearching] = useState(false);

  const researchJob = async () => {
    if (!job) return;
    if (isSample) {
      setResearching(true);
      setPhase("starting");
      await wait(1400);
      setPhase("grouping");
      await wait(1000);
      setSampleJob((j) => updatedSampleJob(j, tags, role, booth.trim()));
      setEditsFor(null);
      setPhase(null);
      setResearching(false);
      return;
    }
    setResearching(true);
    try {
      const started = await outbound.startEventJob(workspaceId, {
        event_name: job.event_name,
        event_date: job.event_date,
        event_location: job.event_location,
        event_url: job.event_url,
        event_description: job.event_description,
        event_role: role,
        booth,
        hashtags: tags,
      });
      setJobId(started.id);
    } catch (err) {
      toast.error(errorMessage(err, "Could not search again."));
    } finally {
      setResearching(false);
    }
  };

  const [addingProspects, setAddingProspects] = useState(false);
  const addToProspects = async () => {
    if (!job) return;
    if (isSample) {
      setAddingProspects(true);
      await wait(900);
      setAddingProspects(false);
      toast.success(`Mock: ${peopleCount} people would be added to Prospects.`);
      return;
    }
    setAddingProspects(true);
    try {
      await outbound.addEventProspects(workspaceId, job.id, selected);
      toast.success("Looking up emails. They show up in Prospects as they're found.");
      void mutateJob();
    } catch (err) {
      toast.error(errorMessage(err, "Could not add prospects."));
    } finally {
      setAddingProspects(false);
    }
  };

  // Groups: the ones passed in from the Events page, otherwise all of them.
  const [selected, setSelected] = useState<string[]>([]);
  const [groupsFor, setGroupsFor] = useState<string | null>(null);
  useEffect(() => {
    if (!job || !job.groups.length || groupsFor === job.id) return;
    const ids = job.groups.map((g) => g.id);
    const fromQuery = job.id === initialJobId ? (initialGroups ?? []).filter((g) => ids.includes(g)) : [];
    setSelected(fromQuery.length ? fromQuery : ids);
    setGroupsFor(job.id);
  }, [job, groupsFor, initialJobId, initialGroups]);

  // Sequence
  const [plan, setPlan] = useState<EventPlanEmail[]>([]);
  const steps: EventSequenceStep[] = useMemo(() => planToSteps(plan), [plan]);
  const [stepsFor, setStepsFor] = useState("");
  const [writing, setWriting] = useState(false);
  const selectionKey = `${jobId}:${[...selected].sort().join(",")}`;

  const writeSequence = async () => {
    if (!jobId) return;
    if (isSample && job) {
      const full = eventPlan(job);
      setPlan([]);
      setWriting(true);
      await wait(500);
      for (let i = 0; i < full.length; i += 1) {
        await wait(650);
        setPlan(full.slice(0, i + 1));
      }
      await wait(700);
      setStepsFor(selectionKey);
      setWriting(false);
      return;
    }
    setWriting(true);
    try {
      const res = await outbound.draftEventSequence(workspaceId, jobId, selected);
      setPlan(
        res.steps.map((st, i) => ({
          id: `step-${i}`,
          phase: "before" as const,
          title: st.subject || `Follow-up ${i}`,
          offset_days: i,
          timing: i === 0 ? "First email" : `${st.delay_days} days later`,
          description: st.body.split("\n").find((l) => l.trim() && !/^hi\b/i.test(l.trim()))?.slice(0, 120) ?? "",
          subject: st.subject,
          body: st.body,
        })),
      );
      setStepsFor(selectionKey);
    } catch (err) {
      toast.error(errorMessage(err, "Could not write the sequence."));
    } finally {
      setWriting(false);
    }
  };

  useEffect(() => {
    if (step !== "who" && stepsFor !== selectionKey && !writing) void writeSequence();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Launch
  const { data: fetchedMailboxes = [], isLoading: mailboxesLoading } = useSWR(
    step !== "who" && !isSample ? ["outbound-mailboxes", workspaceId] : null,
    () => outbound.listMailboxes(workspaceId),
  );
  const mailboxes = isSample ? MOCK_MAILBOXES : fetchedMailboxes;
  const usableMailboxes = mailboxes.filter((m) => m.status === "connected");
  const [mailboxIds, setMailboxIds] = useState<string[]>([]);
  const [mode, setMode] = useState<CampaignMode>("autopilot");
  const [budget, setBudget] = useState<CampaignBudget>(EMPTY_BUDGET);
  const [campaignName, setCampaignName] = useState("");
  const [launching, setLaunching] = useState(false);
  // Screen 4: results after launch (mock).
  const [launched, setLaunched] = useState(false);

  useEffect(() => {
    if (usableMailboxes.length && !mailboxIds.length) setMailboxIds(usableMailboxes.map((m) => m.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mailboxes]);


  const createAndLaunch = async (launch: boolean) => {
    if (!jobId) return;
    if (isSample) {
      setLaunching(true);
      await wait(900);
      setLaunching(false);
      if (launch) {
        toast.success("Mock: campaign launched");
        setLaunched(true);
        window.scrollTo({ top: 0 });
      } else {
        toast.success("Mock: saved as a draft.");
      }
      return;
    }
    if (!mailboxIds.length) return toast.error("Pick at least one mailbox to send from");
    setLaunching(true);
    try {
      const campaign = await outbound.createEventCampaign(workspaceId, jobId, {
        group_ids: selected,
        steps,
        mailbox_ids: mailboxIds,
        mode,
        budget,
        ...(campaignName.trim() ? { name: campaignName.trim() } : {}),
      });
      if (launch) {
        await outbound.launchCampaign(workspaceId, campaign.id);
        toast.success("Campaign launched");
      } else {
        toast.success("Campaign saved as draft");
      }
      void router.push(workspacePath(workspaceId, `/autopilot/${campaign.id}`));
    } catch (err) {
      toast.error(errorMessage(err, "Could not create the campaign"));
    } finally {
      setLaunching(false);
    }
  };

  const picked = job ? job.groups.filter((g) => selected.includes(g.id)) : [];
  const peopleCount = picked.reduce((n, g) => n + g.people, 0);
  const ready = job && (job.status === "ready" || job.status === "done");
  const days = daysToGo(job?.event_date);
  const seq = sequenceSummary(plan, isSample);
  const defaultName = job ? `${job.event_name}${job.booth ? ` · booth ${job.booth}` : ""}` : "";

  if (launched && job) {
    return (
      <div className="min-h-full bg-gray-50 dark:bg-background">
        <EventResults
          job={job}
          selectedGroups={selected}
          sequence={steps}
          campaignName={campaignName.trim() || defaultName}
          onBack={() => void router.push(workspacePath(workspaceId, "/autopilot"))}
        />
      </div>
    );
  }

  return (
    <div className="min-h-full bg-gray-50 dark:bg-background">
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-gray-200 bg-white px-6 dark:border-border dark:bg-card">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onBack} aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="sr-only">Set up an event campaign</h1>
          <EventStepper current={step} onSelect={(s) => setStep(s === "sequence" ? "launch" : s)} />
        </div>
        <span className="shrink-0 text-xs text-muted-foreground">
          Step {EVENT_STEPS.findIndex((x) => x.id === step) + 1} of {EVENT_STEPS.length}
        </span>
      </div>

      <div className={cn("mx-auto space-y-5 px-6 pt-8", (step !== "who" || ready) && !phase ? "max-w-6xl pb-0" : "max-w-3xl pb-8")}>
        {isSample ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <span>
              <strong>Mock data.</strong> UI preview: no AI, LinkedIn or Apollo calls, and nothing is saved or sent.
            </span>
            <button
              type="button"
              className="font-medium underline underline-offset-4"
              onClick={() => {
                setJobId(null);
                setStep("who");
              }}
            >
              Try another event
            </button>
          </div>
        ) : null}
        {step === "who" ? (
          phase || (job && job.status === "searching") ? (
            <SearchProgress phase={phase} job={job ?? null} />
          ) : !jobId || jobError || !job || (job.status === "failed" && !job.groups.length) ? (
            jobId && !job && !jobError ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
              </div>
            ) : (
              <div className="mx-auto max-w-2xl space-y-4">
                {job?.status === "failed" ? (
                  <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
                    {job.error || "The search didn't finish."} Try again below.
                  </p>
                ) : null}
                <Panel title="Which event?" description="Paste the event page, or type its name. Atlas reads it and finds who's going.">
                  <form
                    className="flex flex-col gap-2 sm:flex-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void launchSearch(query);
                    }}
                  >
                    <div className="relative flex-1">
                      <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <Input
                        aria-label="Event page or name"
                        className="pl-9"
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="fieldmarketingforum.com/2027 or Field Marketing Forum 2027"
                      />
                    </div>
                    <Button type="submit" disabled={!query.trim() || busy} className="gap-1.5">
                      {busy ? "A search is running…" : "Find people there"} <ArrowRight className="h-4 w-4" />
                    </Button>
                  </form>
                </Panel>
                {MOCK_EVENT_FLOW ? (
                  <p className="text-center text-xs text-muted-foreground">
                    Just looking?{" "}
                    <button type="button" className="font-medium text-primary hover:underline" onClick={() => setJobId(SAMPLE_EVENT_ID)}>
                      See a sample event
                    </button>
                  </p>
                ) : null}
                {reusable.length ? (
                  <Panel title="Or pick an event you already searched">
                    <div className="space-y-2">
                      {reusable.map((j) => (
                        <button
                          key={j.id}
                          type="button"
                          onClick={() => setJobId(j.id)}
                          className="flex w-full items-center justify-between gap-3 rounded-xl border border-gray-200 p-3 text-left hover:bg-gray-50 dark:border-border dark:hover:bg-muted"
                        >
                          <span className="text-sm font-medium text-gray-900 dark:text-foreground">{j.event_name}</span>
                          <span className="text-xs text-muted-foreground">
                            {j.people_found} people · {j.groups.length} groups
                          </span>
                        </button>
                      ))}
                    </div>
                  </Panel>
                ) : null}
              </div>
            )
          ) : (
            <>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-gray-600 dark:text-muted-foreground">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#0f1a12] text-[#c8f04a]">
                    <CalendarDays className="h-3 w-3" />
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-foreground">{job.event_name}</span>
                  <span>·</span>
                  <select
                    aria-label="How you take part"
                    value={role}
                    onChange={(e) => setRole(e.target.value as EventRole)}
                    className="cursor-pointer rounded bg-transparent pr-1 text-[13px] text-gray-600 underline decoration-dotted underline-offset-4 outline-none hover:text-gray-900 dark:text-muted-foreground"
                  >
                    {(Object.keys(ROLE_LABEL) as EventRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                  {role === "exhibiting" || role === "sponsoring" ? (
                    <>
                      <span>at</span>
                      <input
                        aria-label="Booth"
                        value={booth}
                        onChange={(e) => setBooth(e.target.value)}
                        placeholder="booth"
                        className="w-16 bg-transparent text-[13px] text-gray-900 underline decoration-dotted underline-offset-4 outline-none placeholder:text-gray-400 dark:text-foreground"
                      />
                    </>
                  ) : null}
                  {days !== null ? <span>· {days} day{days === 1 ? "" : "s"} to go</span> : job.event_date ? <span>· {job.event_date}</span> : null}
                  <button
                    type="button"
                    onClick={() => {
                      setJobId(null);
                      setQuery("");
                    }}
                    className="ml-2 text-xs text-gray-400 underline-offset-4 hover:text-gray-700 hover:underline"
                  >
                    Change event
                  </button>
                </div>
                <h2 className="mt-3 text-[30px] font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground">Who should you meet there?</h2>
                <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                  Atlas grouped the people at this event by how well they fit what you sell. Pick one or more — the team
                  books {ROLE_GOAL[role]}.
                </p>
              </div>
              <div className="flex flex-wrap items-start gap-6 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-[3_1_560px] [&>*:last-child]:min-w-0 [&>*:last-child]:flex-[1_1_300px]">
                <WhoToMeet
                  job={job}
                  selected={selected}
                  onChange={setSelected}
                  hashtags={
                    <EventHashtagsCard
                      tags={tags}
                      onChange={setTags}
                      eventUrl={job.event_url}
                      dirty={dirty}
                      researching={researching}
                      onResearch={() => void researchJob()}
                    />
                  }
                />
                <div className="xl:sticky xl:top-20 xl:h-fit xl:max-w-[360px]">
                  <WhoYoullMeet
                    job={job}
                    selected={selected}
                    footer={
                      <button
                        type="button"
                        onClick={() => void addToProspects()}
                        disabled={addingProspects || job.status === "adding" || !selected.length}
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-border dark:bg-card dark:text-muted-foreground"
                      >
                        {job.status === "adding" ? "Adding to prospects…" : "Just add them to Prospects, no campaign"}
                      </button>
                    }
                  />
                </div>
              </div>
              <div className="sticky bottom-0 -mx-6 flex items-center justify-between gap-3 border-t border-gray-200 bg-white/95 px-6 py-3 backdrop-blur dark:border-border dark:bg-card/95">
                <Button variant="outline" onClick={onBack}>
                  <ArrowLeft className="h-4 w-4" /> Back
                </Button>
                <div className="flex items-center gap-3">
                  <span className="hidden text-xs text-muted-foreground sm:inline">Next: event sequence</span>
                  <Button onClick={() => setStep("launch")} disabled={!selected.length || dirty} className="bg-[#2f6b35] hover:bg-[#24552a]">
                    Continue <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )
        ) : null}

        {step !== "who" && job ? (
          <>
            <div className="flex flex-wrap items-start gap-6 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-[3_1_560px] [&>*:last-child]:min-w-0 [&>*:last-child]:flex-[1_1_300px]">
              <div className="min-w-0 space-y-4">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-[13px] text-gray-600 dark:text-muted-foreground">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#0f1a12] text-[#c8f04a]">
                      <CalendarDays className="h-3 w-3" />
                    </span>
                    Atlas planned this around <span className="font-semibold text-gray-900 dark:text-foreground">{job.event_name}</span>
                    {job.event_date ? <span>· {job.event_date}</span> : null}
                  </p>
                  <h2 className="mt-3 text-[30px] font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground">Ready for the event</h2>
                  <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                    Quill timed every email around the event dates. Check the plan, then launch — invitations start going out today.
                  </p>
                </div>

                <div className="flex items-center gap-3 rounded-2xl bg-[#0f1a12] px-4 py-3 text-white">
                  <AgentStack size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      Autopilot plan
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#c8f04a] px-1.5 py-px text-[10px] font-bold text-[#0f1a12]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#3f8f43]" /> Ready
                      </span>
                    </p>
                    <p className="truncate text-xs text-white/60">
                      {seq.short}, timed to the event. Echo books demos into your booth schedule.
                    </p>
                  </div>
                </div>

                {/* How should it run */}
                <div className="rounded-2xl border border-gray-200/80 bg-white p-5 dark:border-border dark:bg-card">
                  <div className="flex items-start gap-3">
                    <SectionNumber n={1} />
                    <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-foreground">How should it run?</p>
                      <p className="text-xs text-muted-foreground">You can switch later in Agent behaviour.</p>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {(
                      [
                        ["autopilot", "Full autopilot", "Finds, writes, sends and follows up without waiting for you. Pause any time.", true],
                        ["review_first", "Review first", "You approve the first batch of emails, then it runs on its own.", false],
                      ] as [CampaignMode, string, string, boolean][]
                    ).map(([m, title, desc, recommended]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        className={cn(
                          "rounded-xl border p-4 text-left transition-all",
                          mode === m ? "border-[#3f8f43] bg-[#f6fbef] ring-2 ring-[#3f8f43]/15 dark:bg-[#3f8f43]/10" : "border-gray-200 hover:border-gray-300 dark:border-border",
                        )}
                      >
                        <p className="flex items-center justify-between gap-2 text-sm font-semibold text-gray-900 dark:text-foreground">
                          <span className="flex items-center gap-2">
                            <span
                              className={cn(
                                "flex h-4 w-4 items-center justify-center rounded-full border",
                                mode === m ? "border-[#3f8f43] bg-[#3f8f43] text-white" : "border-gray-300",
                              )}
                            >
                              {mode === m ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}
                            </span>
                            {title}
                          </span>
                          {recommended ? (
                            <span className="rounded-full bg-[#c8f04a] px-1.5 py-px text-[10px] font-bold text-[#0f1a12]">Recommended</span>
                          ) : null}
                        </p>
                        <p className="mt-1.5 text-xs text-gray-500">{desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <SequenceSection n={2} plan={plan} setPlan={setPlan} writing={writing} onRewrite={() => void writeSequence()} seq={seq} />

                {/* Send from */}
                <div className="rounded-2xl border border-gray-200/80 bg-white p-5 dark:border-border dark:bg-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <SectionNumber n={3} />
                      <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Send from</p>
                      <p className="text-xs text-muted-foreground">Relay spreads sends across these mailboxes and keeps to each one&apos;s daily limit.</p>
                      </div>
                    </div>
                    <Link href={workspacePath(workspaceId, "/settings/integrations")} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900">
                      <Plus className="h-3.5 w-3.5" /> Add mailbox
                    </Link>
                  </div>
                  <div className="mt-3 space-y-2">
                    {mailboxesLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                    ) : !usableMailboxes.length ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        No connected mailbox yet.{" "}
                        <Link className="font-semibold underline" href={workspacePath(workspaceId, "/settings/integrations")}>
                          Connect Gmail, Outlook or SMTP
                        </Link>{" "}
                        and come back.
                      </div>
                    ) : (
                      usableMailboxes.map((m) => {
                        const on = mailboxIds.includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className={cn(
                              "flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-sm",
                              on ? "border-[#3f8f43]/40 bg-[#f6fbef] dark:bg-[#3f8f43]/10" : "border-gray-200 dark:border-border",
                            )}
                          >
                            <span className="flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                className="accent-[#3f8f43]"
                                checked={on}
                                onChange={() => setMailboxIds((ids) => (on ? ids.filter((x) => x !== m.id) : [...ids, m.id]))}
                              />
                              {m.email_address}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-xs text-gray-500">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#3f8f43]" /> Connected · <span className="capitalize">{m.provider}</span>
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Budget */}
                <div className="rounded-2xl border border-gray-200/80 bg-white p-5 dark:border-border dark:bg-card">
                  <div className="mb-3 flex items-start gap-3">
                    <SectionNumber n={4} />
                    <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Budget and limits</p>
                      <p className="text-xs text-muted-foreground">Optional. Leave blank to keep running while you have credits.</p>
                    </div>
                  </div>
                  <BudgetFields value={budget} onChange={setBudget} />
                  <div className="mt-4 space-y-1.5">
                    <Label htmlFor="event-campaign-name">Campaign name</Label>
                    <Input id="event-campaign-name" value={campaignName} placeholder={defaultName} onChange={(e) => setCampaignName(e.target.value)} />
                  </div>
                </div>
              </div>

              {/* Launch summary */}
              <div className="xl:sticky xl:top-20 xl:h-fit xl:max-w-[360px]">
                <div className="rounded-2xl bg-[#0f1a12] p-5 text-white">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
                      <Rocket className="h-4 w-4 text-[#c8f04a]" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold">Launch summary</p>
                      <p className="text-xs text-white/60">What happens when you launch</p>
                    </div>
                  </div>
                  <dl className="mt-4 divide-y divide-white/10 text-xs">
                    {[
                      ["Event", `${job.event_name}${days !== null ? ` · ${days} days` : ""}`],
                      ["Goal", `15 meetings${job.booth ? ` at ${job.booth}` : ""}`],
                      ["Who", picked.map((g) => g.name).join(", ") || "—"],
                      ["People reached", `${peopleCount} people`],
                      ["Run mode", mode === "autopilot" ? "Full autopilot" : "Review first"],
                      ["Sequence", seq.short],
                      ["Send from", `${mailboxIds.length} mailbox${mailboxIds.length === 1 ? "" : "es"}`],
                      ["Budget", budget.max_total_credits ? `${budget.max_total_credits} credits` : "No limit"],
                    ].map(([k, v]) => (
                      <div key={k} className="flex items-start justify-between gap-3 py-2">
                        <dt className="shrink-0 text-white/50">{k}</dt>
                        <dd className="line-clamp-2 text-right text-white">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-3 flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-xs">
                    <span className="text-white/60">Credits to start</span>
                    <span className="font-semibold tabular-nums text-[#c8f04a]">~{peopleCount}</span>
                  </p>
                  <p className="mt-2 text-[11px] text-white/50">
                    About 1 credit per prospect. Scout and Quill only use credits for people they actually email.
                  </p>
                  <button
                    type="button"
                    onClick={() => void createAndLaunch(true)}
                    disabled={launching || writing || !mailboxIds.length || !plan.length}
                    className="mt-4 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#c8f04a] text-sm font-semibold text-[#0f1a12] hover:bg-[#d4f56a] disabled:opacity-50"
                  >
                    {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
                    Create &amp; launch
                  </button>
                  <p className="mt-2 text-center text-[11px] text-white/50">Pause or stop any time from Your team.</p>
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 -mx-6 flex items-center justify-between gap-3 border-t border-gray-200 bg-white/95 px-6 py-3 backdrop-blur dark:border-border dark:bg-card/95">
              <Button variant="outline" onClick={() => setStep("who")}>
                <ArrowLeft className="h-4 w-4" /> Back
              </Button>
              <div className="flex items-center gap-2">
                <span className="hidden text-xs text-muted-foreground sm:inline">Last step</span>
                <Button variant="outline" disabled={launching || writing || !mailboxIds.length || !plan.length} onClick={() => void createAndLaunch(false)}>
                  Save as draft
                </Button>
                <Button
                  disabled={launching || writing || !mailboxIds.length || !plan.length}
                  onClick={() => void createAndLaunch(true)}
                  className="gap-1.5 bg-[#2f6b35] hover:bg-[#24552a]"
                >
                  {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Create &amp; launch <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
