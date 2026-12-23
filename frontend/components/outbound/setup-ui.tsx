/** Shared pieces of the autopilot setup flow: stepper, bottom bar, dark plan cards. */
import type { ReactNode } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { cn } from "@/lib/utils";

export const LIME_BTN =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#c8f04a] px-4 text-[13px] font-semibold text-[#14331f] shadow-[inset_0_-1px_0_rgba(0,0,0,0.08)] transition hover:bg-[#bde63a] disabled:cursor-not-allowed disabled:opacity-50";
export const GHOST_BTN =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 text-[13px] font-medium text-gray-800 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted";
export const MONO_LABEL = "font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-gray-400";

export type SetupStepId = "website" | "profile" | "icp" | "launch";

export const SETUP_STEPS: { id: SetupStepId; label: string }[] = [
  { id: "website", label: "Start" },
  { id: "profile", label: "Company profile" },
  { id: "icp", label: "Ideal customer" },
  { id: "launch", label: "Mailboxes & budget" },
];

export function SetupStepper({
  current,
  skipped,
  onSelect,
}: {
  current: SetupStepId;
  skipped: ReadonlySet<SetupStepId>;
  onSelect: (step: SetupStepId) => void;
}) {
  const idx = SETUP_STEPS.findIndex((s) => s.id === current);
  return (
    <ol className="flex flex-wrap items-center gap-y-2 text-[13px]">
      {SETUP_STEPS.map((s, i) => {
        const done = i < idx;
        const isSkipped = done && skipped.has(s.id);
        const dot = (
          <span
            className={cn(
              "flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
              done && !isSkipped && "bg-gray-950 text-white dark:bg-foreground dark:text-background",
              isSkipped && "border border-amber-400 bg-amber-50 text-amber-600",
              i === idx && "border-2 border-[#1d4a27] bg-[#c8f04a] text-[#14331f]",
              i > idx && "border border-gray-300 text-gray-400",
            )}
          >
            {isSkipped ? "!" : done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
          </span>
        );
        const label = (
          <span className={cn(i === idx ? "font-semibold text-gray-950 dark:text-foreground" : done ? "text-gray-700 dark:text-foreground" : "text-gray-400")}>
            {s.label}
          </span>
        );
        return (
          <li key={s.id} className="flex items-center">
            {done ? (
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                aria-label={isSkipped ? `${s.label}, skipped. Go back to this step` : `Go back to ${s.label}`}
                className="flex items-center gap-2 rounded-md hover:opacity-80"
              >
                {dot}
                {label}
              </button>
            ) : (
              <span className="flex items-center gap-2" aria-current={i === idx ? "step" : undefined}>
                {dot}
                {label}
              </span>
            )}
            {i < SETUP_STEPS.length - 1 ? (
              <span className={cn("mx-3 h-px w-10", i < idx ? "bg-gray-900 dark:bg-foreground" : "bg-gray-200 dark:bg-border")} />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Sticky action bar at the bottom of a setup step. */
export function SetupFooter({
  onBack,
  backLabel = "Back",
  hint,
  children,
}: {
  onBack?: () => void;
  backLabel?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sticky bottom-0 z-20 mt-auto border-t border-gray-200 bg-white/95 backdrop-blur dark:border-border dark:bg-card/95">
      <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-6 py-3">
        {onBack ? (
          <button type="button" onClick={onBack} className={GHOST_BTN}>
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-3">
          {hint ? <span className="hidden text-xs text-gray-500 sm:inline">{hint}</span> : null}
          {children}
        </div>
      </div>
    </div>
  );
}

/** "Atlas read pana.com · Just now" line above a step title. */
export function AgentLine({ agent = "atlas", children }: { agent?: AgentId; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-xs text-gray-500">
      <AgentAvatar id={agent} size="xs" />
      <span>{children}</span>
    </p>
  );
}

export function StepTitle({ eyebrow, title, subtitle }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode }) {
  return (
    <div>
      {eyebrow}
      <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground">{title}</h1>
      {subtitle ? <p className="mt-1 text-sm text-gray-500">{subtitle}</p> : null}
    </div>
  );
}

/** The deep-green card used for plans and summaries. */
export function DarkCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-2xl bg-[#173d24] text-white shadow-[0_18px_40px_-24px_rgba(20,51,31,0.9)]",
        "bg-[radial-gradient(120%_80%_at_100%_0%,rgba(200,240,74,0.14),transparent_55%),linear-gradient(180deg,#1d4a2b,#14331f)]",
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.6)_1px,transparent_1px)] [background-size:28px_28px]"
      />
      <div className="relative">{children}</div>
    </div>
  );
}

export function AiTag({ children = "AI" }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-[#c8f04a] px-1.5 py-px text-[10px] font-semibold text-[#14331f]">
      ✦ {children}
    </span>
  );
}

/** White card with a title row and an optional Edit/Add action. */
export function SetupCard({
  title,
  count,
  subtitle,
  action,
  children,
  className,
  n,
}: {
  title: ReactNode;
  count?: number;
  subtitle?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  n?: number;
}) {
  return (
    <section className={cn("rounded-2xl border border-gray-200/90 bg-white dark:border-border dark:bg-card", className)}>
      <header className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="flex items-start gap-3">
          {n ? (
            <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-gray-200 text-[10px] font-semibold text-gray-500 dark:border-border">
              {n}
            </span>
          ) : null}
          <div>
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">
              {title}
              {count !== undefined ? <span className="rounded-full bg-gray-100 px-1.5 text-[10px] font-medium text-gray-500 dark:bg-muted">{count}</span> : null}
            </h2>
            {subtitle ? <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p> : null}
          </div>
        </div>
        {action}
      </header>
      {children ? <div className="px-5 pb-5 pt-3">{children}</div> : <div className="pb-4" />}
    </section>
  );
}

export function SmallButton({ children, onClick, disabled }: { children: ReactNode; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-800 transition hover:bg-gray-50 disabled:opacity-50 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted"
    >
      {children}
    </button>
  );
}
