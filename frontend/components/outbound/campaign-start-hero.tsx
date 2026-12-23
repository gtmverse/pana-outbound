/**
 * First screen of "Set up an autopilot campaign": one box for anything.
 * Describe people, paste a company website or drop an event page, and the
 * box works out which it is (lib/startIntent). The user can still override.
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowRight, CalendarDays, Globe, Loader2, Search, Sparkles, type LucideIcon } from "lucide-react";
import { AGENTS, AgentAvatar, AgentStack, type AgentId } from "@/components/outbound/agents";
import { websiteHost } from "@/lib/segmentGroups";
import { detectIntent, isUrlLike, type StartIntent } from "@/lib/startIntent";
import { cn } from "@/lib/utils";

export type { StartIntent };

export type StartSubmit = { intent: StartIntent; text: string; url: string };

/** autopilot: the team runs it through and the segments start on their own.
 * review: profile, ideal customer, then mailboxes and budget, one step at a time. */
export type StartMode = "autopilot" | "review";

/** What changes when the team runs it through instead of stopping for review. */
const AUTOPILOT: Record<StartIntent, { cta: string; hint: (host: string) => string }> = {
  search: {
    cta: "Find prospects",
    hint: () =>
      "Atlas turns this into a search and shows who matches. Start it as a segment and the team runs it from there. Searching is free.",
  },
  website: {
    cta: "Start the team",
    hint: (host) =>
      `Atlas reads ${host || "the site"}, picks who to target and starts those segments. You'll see them under the site. Uses 5 credits, plus email writing.`,
  },
  event: {
    cta: "Find people there",
    hint: (host) =>
      `Atlas reads ${host || "the event page"} and finds the sponsors, speakers and attendees who fit you. Uses 5 credits.`,
  },
};

type IntentInfo = {
  label: string;
  icon: LucideIcon;
  cta: string;
  hint: (host: string) => string;
  steps: { title: string; agents: AgentId[] }[];
};

const INTENTS: Record<StartIntent, IntentInfo> = {
  search: {
    label: "Find people",
    icon: Search,
    cta: "Find prospects",
    hint: () => "Atlas turns this into a search and shows who matches before anything is sent. Searching is free.",
    steps: [
      { title: "Understands your ask", agents: ["atlas"] },
      { title: "Finds the people", agents: ["scout"] },
      { title: "Checks their websites", agents: ["scout"] },
      { title: "Writes to each one", agents: ["quill"] },
      { title: "Books the meetings", agents: ["relay", "echo"] },
    ],
  },
  website: {
    label: "Read a website",
    icon: Globe,
    cta: "Analyse website",
    hint: (host) =>
      `Atlas reads ${host || "the site"} to learn what you sell and who buys it, then suggests who to target. Uses 5 credits.`,
    steps: [
      { title: "Reads the website", agents: ["atlas"] },
      { title: "Picks who to target", agents: ["atlas"] },
      { title: "Finds those people", agents: ["scout"] },
      { title: "Writes to each one", agents: ["quill"] },
      { title: "Books the meetings", agents: ["relay", "echo"] },
    ],
  },
  event: {
    label: "Work an event",
    icon: CalendarDays,
    cta: "Find people there",
    hint: (host) =>
      `Atlas reads ${host || "the event page"} and finds the sponsors, speakers and attendees who fit you. Uses 5 credits.`,
    steps: [
      { title: "Reads the event", agents: ["atlas"] },
      { title: "Picks who to meet", agents: ["atlas"] },
      { title: "Finds those people", agents: ["scout"] },
      { title: "Writes before and after", agents: ["quill"] },
      { title: "Books the meetings", agents: ["relay", "echo"] },
    ],
  },
};

const ORDER: StartIntent[] = ["search", "website", "event"];

const EXAMPLES: { text: string; intent: StartIntent }[] = [
  { text: "Heads of Sales at 50–500 person B2B SaaS companies in the US", intent: "search" },
  { text: "Marketing agencies in the UK with a free trial button on their website", intent: "search" },
  { text: "stripe.com", intent: "website" },
  { text: "saastr.com/annual", intent: "event" },
];

function firstUrl(text: string): string {
  return text.trim().split(/\s+/).find(isUrlLike) ?? "";
}

export function CampaignStartHero({
  value,
  onChange,
  onSubmit,
  busy,
  busyLabel,
  links,
  mode,
  onMode,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (start: StartSubmit) => void;
  busy?: boolean;
  busyLabel?: string;
  /** Small links under the box, e.g. "Use saved profile". */
  links?: ReactNode;
  /** Shows the Autopilot / Review steps switch when given with onMode. */
  mode?: StartMode;
  onMode?: (mode: StartMode) => void;
}) {
  const areaRef = useRef<HTMLTextAreaElement>(null);
  // A pill the user clicked wins over detection until the box is cleared.
  const [forced, setForced] = useState<StartIntent | null>(null);
  useEffect(() => {
    areaRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!value.trim()) setForced(null);
  }, [value]);

  const detected = detectIntent(value);
  const intent = forced ?? detected.intent;
  const url = intent === "search" ? "" : detected.url || firstUrl(value);
  const needsLink = intent !== "search" && !url;
  const info = INTENTS[intent];
  const auto = mode === "autopilot";
  const cta = auto ? AUTOPILOT[intent].cta : info.cta;
  const hint = auto ? AUTOPILOT[intent].hint : info.hint;
  const host = url ? websiteHost(url) : "";
  const canSubmit = !busy && !!value.trim() && !needsLink;

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (canSubmit) onSubmit({ intent, text: value.trim(), url });
  };
  // Enter submits; Shift+Enter adds a line.
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-8 h-[420px] opacity-100 dark:opacity-30"
        style={{
          background:
            "radial-gradient(45% 60% at 50% 0%, rgba(200,240,74,0.22) 0%, transparent 70%), radial-gradient(30% 40% at 85% 30%, rgba(63,143,67,0.10) 0%, transparent 70%)",
        }}
      />

      <div className="relative mx-auto max-w-[780px] pt-6 text-center sm:pt-12">
        <span className="inline-flex items-center gap-2 rounded-full border border-black/[0.06] bg-white/80 py-1 pl-1.5 pr-3 text-[12px] font-medium text-gray-600 shadow-[0_1px_2px_rgba(16,24,16,0.04)] backdrop-blur dark:border-white/10 dark:bg-white/[0.04] dark:text-muted-foreground">
          <AgentStack />
          Your AI outbound team
        </span>
        <h2 className="mt-5 text-[34px] font-semibold leading-[1.05] tracking-[-0.035em] text-gray-950 sm:text-[50px] dark:text-foreground">
          What should the team go after?
        </h2>
        <p className="mx-auto mt-3 max-w-[560px] text-[15px] leading-relaxed text-gray-500 dark:text-muted-foreground">
          Describe the people you want, paste a company website, or drop an event page. Thalir works out which it is.
        </p>

        <form onSubmit={submit} className="mt-8 text-left">
          <div className="overflow-hidden rounded-[26px] border border-black/[0.08] bg-white shadow-[0_1px_2px_rgba(16,24,16,0.04),0_24px_60px_-30px_rgba(16,40,20,0.35)] transition-shadow focus-within:border-black/[0.14] focus-within:shadow-[0_1px_2px_rgba(16,24,16,0.04),0_28px_70px_-28px_rgba(16,40,20,0.45)] dark:border-white/10 dark:bg-card">
            <textarea
              ref={areaRef}
              aria-label="Describe people, or paste a website or event page"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={onKey}
              disabled={busy}
              rows={3}
              maxLength={1000}
              placeholder="Find Heads of Sales at 50–500 person SaaS companies in the US with a free trial on their website"
              className="block min-h-[112px] w-full resize-none bg-transparent px-6 pt-5 text-[17px] leading-relaxed text-gray-950 outline-none placeholder:text-gray-400 disabled:opacity-60 dark:text-foreground"
            />
            <div className="flex items-center gap-2 border-t border-black/[0.05] bg-[#f7f8f5] px-3 py-2.5 dark:border-white/[0.06] dark:bg-white/[0.02]">
              <div role="radiogroup" aria-label="What this is" className="flex min-w-0 flex-wrap items-center gap-1.5">
                {ORDER.map((id) => {
                  const it = INTENTS[id];
                  const on = intent === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={busy}
                      onClick={() => {
                        setForced(id === detected.intent ? null : id);
                        areaRef.current?.focus();
                      }}
                      className={cn(
                        "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium transition-all",
                        on
                          ? "bg-white text-gray-950 shadow-[0_1px_2px_rgba(16,24,16,0.06),0_4px_12px_-6px_rgba(16,24,16,0.25)] ring-1 ring-black/[0.06] dark:bg-white/[0.1] dark:text-white dark:ring-white/10"
                          : "text-gray-500 hover:bg-white/70 hover:text-gray-900 dark:text-muted-foreground dark:hover:bg-white/[0.05]",
                      )}
                    >
                      <it.icon className={cn("h-3.5 w-3.5", on && "text-[#3f8f43] dark:text-[#c8f04a]")} />
                      {it.label}
                      {on && value.trim() && !forced ? (
                        <span className="rounded-md bg-[#eef6e4] px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-[#3f8f43] dark:bg-[#c8f04a]/15 dark:text-[#c8f04a]">
                          Auto
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              {mode && onMode ? (
                <div
                  role="radiogroup"
                  aria-label="How the team works"
                  className="ml-auto flex shrink-0 items-center rounded-xl bg-black/[0.04] p-0.5 dark:bg-white/[0.06]"
                >
                  {(
                    [
                      ["autopilot", "Autopilot", "The team runs it through and starts the segments"],
                      ["review", "Review steps", "Check the profile, pick who to target, then choose mailboxes and budget"],
                    ] as const
                  ).map(([id, label, title]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={mode === id}
                      title={title}
                      disabled={busy}
                      onClick={() => onMode(id)}
                      className={cn(
                        "h-8 rounded-[10px] px-2.5 text-[12px] font-medium transition-all",
                        mode === id
                          ? "bg-white text-gray-950 shadow-[0_1px_2px_rgba(16,24,16,0.08)] dark:bg-white/[0.12] dark:text-white"
                          : "text-gray-500 hover:text-gray-900 dark:text-muted-foreground dark:hover:text-white",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
              <button
                type="submit"
                disabled={!canSubmit}
                className={cn(mode && onMode ? "" : "ml-auto", " inline-flex h-11 shrink-0 items-center gap-2 rounded-2xl bg-gray-950 px-4 text-[14px] font-semibold text-white shadow-[0_8px_18px_-8px_rgba(15,26,18,0.8)] transition-all hover:bg-gray-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-30 dark:bg-[#c8f04a] dark:text-[#0f1a12]")}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span className="hidden sm:inline">{busy && busyLabel ? busyLabel : cta}</span>
                {!busy ? <ArrowRight className="h-4 w-4" /> : null}
              </button>
            </div>
          </div>

          <p
            aria-live="polite"
            className={cn(
              "mt-3 flex items-start gap-2 px-2 text-[13px] leading-relaxed",
              needsLink && value.trim() ? "text-amber-700 dark:text-amber-300" : "text-gray-500 dark:text-muted-foreground",
            )}
          >
            <Sparkles className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[#3f8f43] dark:text-[#c8f04a]" />
            {needsLink && value.trim()
              ? intent === "event"
                ? "Paste the event’s page (for example saastr.com/annual) to work an event."
                : "Paste a website (for example acme.com) to have Atlas read it."
              : hint(host)}
          </p>
        </form>

        {!value.trim() ? (
          <div className="mt-7">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">Try one</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {EXAMPLES.map((ex) => {
                const Icon = INTENTS[ex.intent].icon;
                return (
                  <button
                    key={ex.text}
                    type="button"
                    onClick={() => {
                      onChange(ex.text);
                      areaRef.current?.focus();
                    }}
                    className="inline-flex items-center gap-2 rounded-full border border-black/[0.07] bg-white px-3.5 py-2 text-[13px] text-gray-700 shadow-[0_1px_2px_rgba(16,24,16,0.03)] transition-all hover:-translate-y-px hover:border-black/[0.12] hover:text-gray-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-muted-foreground dark:hover:text-foreground"
                  >
                    <Icon className="h-3.5 w-3.5 text-gray-400" />
                    {ex.text}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {links ? (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[13px] text-gray-500 [&_a:hover]:text-gray-950 [&_a]:underline [&_a]:decoration-gray-300 [&_a]:underline-offset-4 [&_button:hover]:text-gray-950 [&_button]:underline [&_button]:decoration-gray-300 [&_button]:underline-offset-4 dark:text-muted-foreground">
            {links}
          </div>
        ) : null}
      </div>

      {/* How the team handles it, for what was detected */}
      <div className="relative mx-auto mt-14 max-w-[960px]">
        <p className="text-center text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">
          Then the team takes it from there
        </p>
        <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {info.steps.map((s, i) => (
            <li
              key={`${intent}-${s.title}`}
              className="flex items-center gap-3 rounded-2xl border border-black/[0.05] bg-white/70 px-3 py-3 text-left backdrop-blur motion-safe:animate-in motion-safe:fade-in dark:border-white/[0.06] dark:bg-white/[0.03]"
            >
              <span className="flex -space-x-2">
                {s.agents.map((id) => (
                  <AgentAvatar key={id} id={id} size="sm" className="ring-2 ring-white dark:ring-card" />
                ))}
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-medium tabular-nums text-gray-400">0{i + 1}</span>
                <span className="block text-[13px] font-semibold leading-snug text-gray-900 dark:text-foreground">{s.title}</span>
                <span className="block truncate text-[11px] text-gray-500 dark:text-muted-foreground">
                  {s.agents.map((id) => AGENTS[id].name).join(" · ")}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
