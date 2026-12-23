/**
 * First screen of "Set up an autopilot campaign": a dark hero that starts the
 * campaign from your website or from an event, with what the team does next.
 */
import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CalendarDays, ChevronRight, Globe, Loader2, Sparkles, type LucideIcon } from "lucide-react";
import { AGENTS, AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { cn } from "@/lib/utils";

export type StartMode = "website" | "event";

const STEPS: Record<StartMode, { title: string; agents: AgentId[] }[]> = {
  website: [
    { title: "Reading your website", agents: ["atlas"] },
    { title: "Picking who to target", agents: ["atlas"] },
    { title: "Finding those people", agents: ["scout"] },
    { title: "Writing to each one", agents: ["quill"] },
    { title: "Booking meetings", agents: ["relay", "echo"] },
  ],
  event: [
    { title: "Reading the event", agents: ["atlas"] },
    { title: "Picking who to meet", agents: ["atlas"] },
    { title: "Finding those people", agents: ["scout"] },
    { title: "Writing before and after", agents: ["quill"] },
    { title: "Booking meetings", agents: ["relay", "echo"] },
  ],
};

const COPY: Record<StartMode, { title: string; accent: string; body: string; placeholder: string; cta: string; note: string }> = {
  website: {
    title: "Who buys what you sell?",
    accent: "Let the team find your clients.",
    body: "Enter your website. Atlas learns what you sell and who buys it, Scout finds those exact people, Quill writes to each one, and Relay books the meetings.",
    placeholder: "yourcompany.com",
    cta: "Analyse website",
    note: "Reading a website uses 5 credits.",
  },
  event: {
    title: "Going to an event?",
    accent: "Let the team fill your calendar.",
    body: "Paste the event page. Atlas finds the sponsors, exhibitors and attendees who fit you, Quill writes before and after the event, and Relay books the meetings.",
    placeholder: "event page, e.g. fieldmarketingforum.com/2027",
    cta: "Find people there",
    note: "Reading an event uses 5 credits, the same as a website.",
  },
};

function ModeToggle({ mode, onChange }: { mode: StartMode; onChange: (m: StartMode) => void }) {
  const item = (m: StartMode, Icon: LucideIcon, label: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => onChange(m)}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-all",
        mode === m ? "bg-[#c8f04a] text-[#0f1a12]" : "text-white/75 hover:text-white",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="Start from" className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 p-1">
      {item("website", Globe, "From my website")}
      {item(
        "event",
        CalendarDays,
        <>
          Around an event
          <span className="rounded-full bg-[#0f1a12] px-1.5 py-px text-[10px] font-bold tracking-wide text-[#c8f04a]">NEW</span>
        </>,
      )}
    </div>
  );
}

function StepCard({ index, title, agents }: { index: number; title: string; agents: AgentId[] }) {
  return (
    <div className="flex h-full flex-col rounded-2xl border border-gray-200/80 bg-white p-4 text-left shadow-[0_1px_2px_rgba(16,24,16,0.04)] dark:border-border dark:bg-card">
      <div className="flex items-start justify-between">
        <span className="flex -space-x-2">
          {agents.map((id) => (
            <AgentAvatar key={id} id={id} size="md" className="ring-2 ring-white dark:ring-card" />
          ))}
        </span>
        <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-gray-500 dark:bg-muted dark:text-muted-foreground">
          {String(index + 1).padStart(2, "0")}
        </span>
      </div>
      <span className="mt-5 text-[14px] font-semibold leading-snug text-gray-900 dark:text-foreground">{title}</span>
      <span className="mt-auto inline-flex items-center gap-1.5 pt-3 text-[12px] text-gray-500 dark:text-muted-foreground">
        <span className="h-1.5 w-1.5 rounded-full bg-[#7cc243]" />
        {agents.length > 1 ? agents.map((id) => AGENTS[id].name).join(" · ") : `${AGENTS[agents[0]].name} · ${AGENTS[agents[0]].role}`}
      </span>
    </div>
  );
}

export function CampaignStartHero({
  mode,
  onModeChange,
  value,
  onChange,
  onSubmit,
  busy,
  busyLabel,
  links,
}: {
  mode: StartMode;
  onModeChange: (m: StartMode) => void;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  busy?: boolean;
  busyLabel?: string;
  /** Small links under the input, e.g. "Search events by name". */
  links?: ReactNode;
}) {
  const copy = COPY[mode];
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, [mode]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy && value.trim()) onSubmit();
  };

  return (
    <div className="space-y-4">
      <section
        className="relative overflow-hidden rounded-[28px] px-6 py-12 text-center text-white sm:px-10"
        style={{
          background:
            "radial-gradient(80% 70% at 85% 0%, rgba(200,240,74,0.18) 0%, transparent 60%), radial-gradient(60% 60% at 0% 100%, rgba(63,143,67,0.35) 0%, transparent 70%), linear-gradient(160deg, #10281a 0%, #0b1a10 55%, #0f2416 100%)",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 50% 50%, transparent 0 38%, #fff 38.2% 38.4%, transparent 38.6% 52%, #fff 52.2% 52.4%, transparent 52.6%)",
          }}
        />
        <div className="relative">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[12px] text-white/80">
            <Sparkles className="h-3 w-3 text-[#c8f04a]" /> Your AI outbound agent
          </span>
          <div className="mt-4">
            <ModeToggle mode={mode} onChange={onModeChange} />
          </div>
          <h2 className="mt-6 text-[32px] font-semibold leading-[1.08] tracking-[-0.03em] sm:text-[44px]">
            {copy.title}
            <span className="block text-[#c8f04a]">{copy.accent}</span>
          </h2>
          <p className="mx-auto mt-4 max-w-[560px] text-[14px] leading-relaxed text-white/70">{copy.body}</p>

          <form
            onSubmit={submit}
            className="mx-auto mt-7 flex max-w-[620px] items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.06] p-1.5 pl-4 backdrop-blur"
          >
            <Globe className="h-4 w-4 shrink-0 text-white/50" />
            <span className="hidden font-mono text-[13px] text-white/40 sm:inline">https://</span>
            <input
              ref={inputRef}
              aria-label={mode === "event" ? "Event page" : "Your website"}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              disabled={busy}
              placeholder={copy.placeholder}
              inputMode="url"
              className="h-10 min-w-0 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-white/40"
            />
            <button
              type="submit"
              disabled={busy || !value.trim()}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#c8f04a] px-4 text-[14px] font-semibold text-[#0f1a12] transition-all hover:bg-[#d4f56a] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {busy && busyLabel ? busyLabel : copy.cta}
              {!busy ? <ArrowRight className="h-4 w-4" /> : null}
            </button>
          </form>
          {links ? (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] text-white/60 [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-white [&_button]:underline [&_button]:underline-offset-4 [&_button:hover]:text-white">
              {links}
            </div>
          ) : null}
        </div>
      </section>

      <div className="flex flex-wrap items-stretch gap-y-3 lg:flex-nowrap">
        {STEPS[mode].map((s, i) => (
          <div key={s.title} className="flex basis-1/2 items-center sm:basis-1/3 lg:basis-0 lg:flex-1">
            <div className="h-full flex-1 px-1">
              <StepCard index={i} {...s} />
            </div>
            {i < STEPS[mode].length - 1 ? (
              <span className="hidden h-5 w-5 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-400 lg:flex dark:border-border dark:bg-card">
                <ChevronRight className="h-3 w-3" />
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <p className="text-center text-[12px] text-gray-400">{copy.note}</p>
    </div>
  );
}
