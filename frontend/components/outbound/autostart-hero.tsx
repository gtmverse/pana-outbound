/**
 * Agent home, first visit: the "brief your team" screen.
 * Greeting + three ways to start + a composer pinned to the bottom, with the
 * five agents waiting on the right.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/router";
import toast from "react-hot-toast";
import {
  ArrowUp,
  CalendarCheck,
  CalendarDays,
  Globe,
  Loader2,
  PenLine,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import { AGENTS, AGENT_ORDER, AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { useAgentPanel } from "@/components/agent-panel";
import { CampaignStartHero } from "@/components/outbound/campaign-start-hero";
import { useAccess } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { errorMessage, outbound, type AutostartJob } from "@/lib/outbound";

export function normalizeUrl(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

const AGENT_JOB: Record<AgentId, string> = {
  atlas: "Learns what you sell and who buys it",
  scout: "Finds those exact people, verified emails",
  quill: "Writes each one a personal email",
  relay: "Sends from your own mailboxes",
  echo: "Answers replies and books meetings",
};

const FORM_ID = "autostart-form";

/* ---------- Pieces ---------- */

function HeroStar() {
  return (
    <div className="relative mx-auto h-[150px] w-[150px]" aria-hidden="true">
      <div className="absolute inset-6 rounded-full bg-[#c8f04a]/40 blur-3xl dark:bg-[#c8f04a]/15" />
      <svg viewBox="0 0 200 200" className="relative h-full w-full motion-safe:animate-[heroStar_9s_ease-in-out_infinite]">
        <defs>
          <radialGradient id="hero-star-fill" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f4ffd6" />
            <stop offset="45%" stopColor="#c8f04a" />
            <stop offset="100%" stopColor="#3f8f43" stopOpacity="0.85" />
          </radialGradient>
          <linearGradient id="hero-star-ray" x1="0" x2="1">
            <stop offset="0%" stopColor="#3f8f43" stopOpacity="0" />
            <stop offset="50%" stopColor="#3f8f43" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#3f8f43" stopOpacity="0" />
          </linearGradient>
          <filter id="hero-star-soft" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="1.2" />
          </filter>
        </defs>
        <g transform="rotate(45 100 100)">
          <rect x="0" y="99.5" width="200" height="1" fill="url(#hero-star-ray)" />
          <rect x="0" y="99.5" width="200" height="1" fill="url(#hero-star-ray)" transform="rotate(90 100 100)" />
        </g>
        <path
          d="M100 14 C107 72 128 93 186 100 C128 107 107 128 100 186 C93 128 72 107 14 100 C72 93 93 72 100 14Z"
          fill="url(#hero-star-fill)"
          filter="url(#hero-star-soft)"
          opacity="0.95"
        />
        <circle cx="100" cy="100" r="7" fill="#fff" opacity="0.9" />
      </svg>
      <style jsx global>{`
        @keyframes heroStar {
          0%,
          100% {
            transform: rotate(0deg) scale(1);
          }
          50% {
            transform: rotate(8deg) scale(1.04);
          }
        }
      `}</style>
    </div>
  );
}

function ActionCard({
  icon: Icon,
  title,
  body,
  active,
  onClick,
  disabled,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  active?: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "group flex h-full flex-col rounded-2xl border bg-white/90 p-4 text-left shadow-[0_1px_2px_rgba(16,24,16,0.04)] backdrop-blur transition-all hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-14px_rgba(16,40,20,0.25)] disabled:pointer-events-none disabled:opacity-60 dark:bg-card/80",
        active
          ? "border-[#3f8f43]/40 ring-4 ring-[#3f8f43]/10"
          : "border-white dark:border-border",
      )}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f1fbd9] via-[#dff3b8] to-[#b9dfb2] text-[#2f6b35] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_6px_14px_-6px_rgba(63,143,67,0.45)]">
        <Icon className="h-5 w-5" strokeWidth={1.9} />
      </span>
      <span className="mt-8 text-[14px] font-semibold text-gray-900 dark:text-foreground">{title}</span>
      <span className="mt-1 text-[13px] leading-snug text-gray-500 dark:text-muted-foreground">{body}</span>
    </button>
  );
}

type HeroMode = "website" | "event";

function ModeToggle({ mode, onChange }: { mode: HeroMode; onChange: (m: HeroMode) => void }) {
  const item = (m: HeroMode, Icon: LucideIcon, label: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => onChange(m)}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-all",
        mode === m
          ? "bg-[#0f1a12] text-white shadow-[0_6px_14px_-8px_rgba(15,26,18,0.8)] dark:bg-[#c8f04a] dark:text-[#0f1a12]"
          : "text-gray-600 hover:text-gray-900 dark:text-muted-foreground dark:hover:text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
  return (
    <div
      role="tablist"
      aria-label="What should the team start from?"
      className="inline-flex items-center gap-1 rounded-full border border-white bg-white/90 p-1 shadow-[0_1px_2px_rgba(16,24,16,0.04)] backdrop-blur dark:border-border dark:bg-card/80"
    >
      {item("website", Globe, "From my website")}
      {item(
        "event",
        CalendarDays,
        <>
          Around an event
          <span className="rounded-full bg-[#c8f04a] px-1.5 py-px text-[10px] font-bold tracking-wide text-[#0f1a12]">NEW</span>
        </>,
      )}
    </div>
  );
}

function Chip({
  icon: Icon,
  children,
  active,
  onClick,
}: {
  icon: LucideIcon;
  children: ReactNode;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium transition-colors",
        active
          ? "border-[#3f8f43]/30 bg-[#eef8e2] text-[#24552a] dark:bg-[#3f8f43]/15 dark:text-[#c8f04a]"
          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {children}
    </button>
  );
}

function TeamRail({
  ready,
  submitting,
  canStart,
  label = "Find my clients",
}: {
  ready: boolean;
  submitting: boolean;
  canStart: boolean;
  label?: string;
}) {
  // The docked agent panel takes 380px, so the rail needs a wider window to fit beside the hero.
  const { open: panelOpen } = useAgentPanel();
  return (
    <aside
      className={cn(
        "hidden w-[320px] shrink-0 flex-col rounded-[24px] border border-white bg-white/90 p-5 shadow-[0_1px_2px_rgba(16,24,16,0.04),0_24px_48px_-28px_rgba(16,40,20,0.25)] backdrop-blur dark:border-border dark:bg-card/80",
        panelOpen ? "min-[1760px]:flex" : "xl:flex",
      )}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-gray-900 dark:text-foreground">Your team</h2>
        <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-gray-600 dark:bg-muted dark:text-muted-foreground">
          5 agents
        </span>
      </div>
      <p className="mt-1 text-[13px] text-gray-500 dark:text-muted-foreground">They start the moment you brief them.</p>

      <ul className="mt-4 flex-1 divide-y divide-gray-100 dark:divide-border">
        {AGENT_ORDER.map((id) => {
          const a = AGENTS[id];
          return (
            <li key={id} className="flex gap-3 py-3.5">
              <AgentAvatar id={id} size="md" working={ready && id === "atlas"} />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] text-gray-900 dark:text-foreground">
                  <span className="font-semibold">{a.name}</span>
                  <span className="text-gray-400"> · {a.role}</span>
                </p>
                <p className="mt-0.5 text-[13px] leading-snug text-gray-500 dark:text-muted-foreground">{AGENT_JOB[id]}</p>
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-gray-400">
                  <span
                    className={cn("h-1.5 w-1.5 rounded-full", ready ? "bg-[#7cc243]" : "bg-gray-300 dark:bg-muted-foreground/50")}
                  />
                  {ready ? (id === "atlas" ? "Ready to start" : "Ready") : "Waiting for your brief"}
                </p>
              </div>
            </li>
          );
        })}
      </ul>

      <button
        type="submit"
        form={FORM_ID}
        disabled={!ready || submitting || !canStart}
        className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#0f1a12] text-[14px] font-semibold text-white shadow-[0_10px_24px_-10px_rgba(15,26,18,0.7)] transition-all hover:bg-[#1a2b1e] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-[#c8f04a]" />}
        {label}
      </button>
    </aside>
  );
}

/* ---------- Hero ---------- */

export function AutostartHero({
  workspaceId,
  onStarted,
  initialWebsite = "",
  initialDescription = "",
  restart = false,
}: {
  workspaceId: string;
  onStarted: (job: AutostartJob) => void;
  initialWebsite?: string;
  initialDescription?: string;
  /** Replace a previous (failed or running) run instead of being rejected. */
  restart?: boolean;
}) {
  const { data: session } = useSession();
  const router = useRouter();
  const [mode, setMode] = useState<HeroMode>("website");
  const [eventUrl, setEventUrl] = useState("");
  const eventRef = useRef<HTMLInputElement>(null);
  const isEvent = mode === "event" && !restart;
  const firstName = (session?.user?.name || "").trim().split(/\s+/)[0] || "";

  const [noWebsite, setNoWebsite] = useState(!initialWebsite && !!initialDescription);
  // Event typed straight into this composer (name or page), next to website / describe.
  const [eventInline, setEventInline] = useState(false);
  const [website, setWebsite] = useState(initialWebsite);
  const [description, setDescription] = useState(initialDescription);
  const [booking, setBooking] = useState("");
  const [showBooking, setShowBooking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const websiteRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const bookingRef = useRef<HTMLInputElement>(null);

  // Website typed on the marketing page before sign-up.
  useEffect(() => {
    if (initialWebsite) return;
    try {
      const stored = sessionStorage.getItem("autostart_website");
      if (stored) setWebsite(stored);
    } catch {
      /* storage unavailable */
    }
  }, [initialWebsite]);

  const canStart = useAccess().can("segments", "create");
  const ready = isEvent
    ? eventUrl.trim().includes(".")
    : eventInline
      ? eventUrl.trim().length >= 3
      : noWebsite
      ? description.trim().length >= 20
      : website.trim().includes(".");
  const canSubmit = canStart && ready;

  const chooseWebsite = () => {
    setNoWebsite(false);
    setEventInline(false);
    requestAnimationFrame(() => websiteRef.current?.focus());
  };
  const chooseDescription = () => {
    setNoWebsite(true);
    setEventInline(false);
    requestAnimationFrame(() => descriptionRef.current?.focus());
  };
  const chooseEvent = () => {
    setEventInline(true);
    setNoWebsite(false);
    requestAnimationFrame(() => eventRef.current?.focus());
  };
  const toggleBooking = () => {
    setShowBooking((v) => {
      if (!v) requestAnimationFrame(() => bookingRef.current?.focus());
      return !v;
    });
  };

  const chooseMode = (m: HeroMode) => {
    setMode(m);
    requestAnimationFrame(() => (m === "event" ? eventRef.current : websiteRef.current)?.focus());
  };
  const eventSetup = (url?: string) =>
    workspacePath(
      workspaceId,
      `/autopilot/setup?source=event${
        url?.trim() ? `&url=${encodeURIComponent(/\s/.test(url.trim()) || !url.includes(".") ? url.trim() : normalizeUrl(url))}` : ""
      }`,
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit || submitting) return;
    if (isEvent || eventInline) {
      setSubmitting(true);
      void router.push(eventSetup(eventUrl)).finally(() => setSubmitting(false));
      return;
    }
    setSubmitting(true);
    try {
      const job = await outbound.startAutostart(workspaceId, {
        ...(noWebsite ? { description: description.trim() } : { website_url: normalizeUrl(website) }),
        ...(booking.trim() ? { booking_url: normalizeUrl(booking) } : {}),
        ...(restart ? { restart: true } : {}),
      });
      try {
        sessionStorage.removeItem("autostart_website");
      } catch {
        /* storage unavailable */
      }
      onStarted(job);
    } catch (err) {
      toast.error(errorMessage(err, "Could not start the agent. Try again."));
    } finally {
      setSubmitting(false);
    }
  };

  const title = restart ? "Brief your team again" : firstName ? `Welcome, ${firstName}!` : "Welcome!";
  const subtitle = restart
    ? "Change the website or description and the team starts over."
    : "What do you sell? Enter your website and your team gets to work.";

  // "Around an event": the dark start card with the event steps underneath.
  if (isEvent) {
    return (
      <div className="mx-auto w-full max-w-[1040px] px-4 py-8 sm:px-6">
        <CampaignStartHero
          mode="event"
          onModeChange={chooseMode}
          value={eventUrl}
          onChange={setEventUrl}
          onSubmit={() => void router.push(eventSetup(eventUrl))}
          busy={submitting}
          links={
            <>
              <Link href={eventSetup()}>Search events by name</Link>
              <Link href={workspacePath(workspaceId, "/leads?import=1")}>Upload an attendee list (CSV)</Link>
            </>
          }
        />
      </div>
    );
  }

  return (
    <div className="relative flex min-h-[calc(100vh-4rem)] gap-5 overflow-hidden p-4 sm:p-6">
      {/* Soft backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-100 dark:opacity-30"
        style={{
          background:
            "radial-gradient(70% 55% at 85% 110%, rgba(200,240,74,0.28) 0%, transparent 70%), radial-gradient(55% 45% at 10% 105%, rgba(63,143,67,0.16) 0%, transparent 70%), radial-gradient(40% 30% at 50% 18%, rgba(200,240,74,0.12) 0%, transparent 70%)",
        }}
      />

      <section className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
          <HeroStar />
          {!restart ? (
            <div className="mt-5">
              <ModeToggle mode={mode} onChange={chooseMode} />
            </div>
          ) : null}
          <h1 className="mt-6 text-[36px] font-semibold leading-[1.05] tracking-[-0.035em] text-gray-900 sm:text-[52px] dark:text-foreground">
            {title}
          </h1>
          <p className="mt-3 text-[15px] text-gray-500 dark:text-muted-foreground">{subtitle}</p>

          {!canStart ? (
            <p className="mx-auto mt-6 max-w-md rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-muted-foreground dark:border-border dark:bg-card">
              You have view-only access. An admin or member can brief the team.
            </p>
          ) : null}

          {/* Columns follow the space actually available (sidebar and agent panel included), not the window width. */}
          <div className="mt-10 grid w-full max-w-[1000px] grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
            <ActionCard
              icon={Globe}
              title="Enter your website"
              body="Atlas reads it to learn what you sell"
              active={!noWebsite && !eventInline}
              onClick={chooseWebsite}
              disabled={!canStart}
            />
            <ActionCard
              icon={PenLine}
              title="Describe what you sell"
              body="No website? Tell the team in a few lines"
              active={noWebsite}
              onClick={chooseDescription}
              disabled={!canStart}
            />
            <ActionCard
              icon={CalendarDays}
              title="Going to an event?"
              body="Type the event name and the team finds who's going"
              active={eventInline}
              onClick={chooseEvent}
              disabled={!canStart}
            />
            <ActionCard
              icon={CalendarCheck}
              title="Add a booking link"
              body="Echo offers it when a prospect wants to meet"
              active={showBooking}
              onClick={toggleBooking}
              disabled={!canStart}
            />
          </div>
        </div>

        {/* Composer */}
        <form
          id={FORM_ID}
          onSubmit={submit}
          className="mx-auto w-full max-w-[880px] rounded-[24px] border border-white bg-white/95 p-3 shadow-[0_1px_2px_rgba(16,24,16,0.04),0_20px_40px_-24px_rgba(16,40,20,0.3)] backdrop-blur dark:border-border dark:bg-card/90"
        >
          <div className="flex items-start gap-2.5 px-2 pt-1.5">
            {eventInline ? (
              <CalendarDays className="mt-[11px] h-4 w-4 shrink-0 text-[#3f8f43] dark:text-[#c8f04a]" />
            ) : (
              <Sparkles className="mt-[11px] h-4 w-4 shrink-0 text-[#3f8f43] dark:text-[#c8f04a]" />
            )}
            {eventInline ? (
              <input
                ref={eventRef}
                autoFocus
                aria-label="Event name or page"
                value={eventUrl}
                onChange={(e) => setEventUrl(e.target.value)}
                disabled={!canStart}
                placeholder="Event name or page, e.g. Field Marketing Forum 2027"
                className="h-10 w-full bg-transparent text-[15px] text-gray-900 outline-none placeholder:text-gray-400 dark:text-foreground"
              />
            ) : noWebsite ? (
              <textarea
                ref={descriptionRef}
                aria-label="Describe what you sell and who buys it"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={!canStart}
                placeholder="We help independent dental clinics in the UK fill empty appointment slots with an SMS reminder service. Buyers are practice owners and practice managers."
                className="min-h-[72px] w-full resize-none bg-transparent py-2 text-[15px] text-gray-900 outline-none placeholder:text-gray-400 dark:text-foreground"
              />
            ) : (
              <input
                ref={websiteRef}
                autoFocus
                aria-label="Your website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                disabled={!canStart}
                placeholder="yourcompany.com"
                inputMode="url"
                autoComplete="url"
                className="h-10 w-full bg-transparent text-[15px] text-gray-900 outline-none placeholder:text-gray-400 dark:text-foreground"
              />
            )}
          </div>

          {showBooking ? (
            <div className="mx-2 mt-1 flex items-center gap-2 rounded-xl bg-gray-50 px-3 dark:bg-muted">
              <CalendarCheck className="h-4 w-4 shrink-0 text-gray-400" />
              <input
                ref={bookingRef}
                aria-label="Booking link (optional)"
                value={booking}
                onChange={(e) => setBooking(e.target.value)}
                placeholder="calendly.com/you/intro (optional)"
                inputMode="url"
                className="h-10 w-full bg-transparent text-[14px] text-gray-900 outline-none placeholder:text-gray-400 dark:text-foreground"
              />
              <button
                type="button"
                onClick={() => {
                  setBooking("");
                  setShowBooking(false);
                }}
                aria-label="Remove booking link"
                className="rounded-md p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-background"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Chip icon={Globe} active={!noWebsite && !eventInline} onClick={chooseWebsite}>
              Website
            </Chip>
            <Chip icon={PenLine} active={noWebsite} onClick={chooseDescription}>
              Describe instead
            </Chip>
            <Chip icon={CalendarDays} active={eventInline} onClick={chooseEvent}>
              Event
            </Chip>
            <Chip icon={CalendarCheck} active={showBooking} onClick={toggleBooking}>
              Booking link
            </Chip>
            <span className="ml-auto min-w-0 truncate text-[12px] text-gray-400">
              <span className="hidden md:inline">
                {noWebsite && !ready && description.trim() ? "A little more detail, at least 20 characters" : ""}
              </span>
            </span>
            <button
              type="submit"
              disabled={!canSubmit || submitting}
              aria-label={eventInline ? "Find people there" : "Find my clients"}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0f1a12] text-white shadow-[0_8px_18px_-8px_rgba(15,26,18,0.8)] transition-all hover:bg-[#1a2b1e] active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 dark:bg-[#c8f04a] dark:text-[#0f1a12]"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" strokeWidth={2.25} />}
            </button>
          </div>
        </form>
      </section>

      <TeamRail ready={ready} submitting={submitting} canStart={canStart} label={eventInline ? "Find people there" : "Find my clients"} />
    </div>
  );
}
