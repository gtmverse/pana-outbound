"use client";

/**
 * How many people Scout finds (and Quill writes to) per segment before a
 * mailbox is connected, up to SAMPLE_MAX. Each person costs credits, so the
 * choice shows what it spends.
 */

import { cn } from "@/lib/utils";

export const SAMPLE_CHOICES = [5, 10, 15, 20] as const;
export const SAMPLE_MAX = 20;
export const SAMPLE_DEFAULT = 20;

export function sampleLabel(n: number | null | undefined) {
  return `${Math.min(n || SAMPLE_DEFAULT, SAMPLE_MAX).toLocaleString()} people`;
}

export function SampleSizePicker({
  value,
  onChange,
  costPerLead,
  segments = 1,
  disabled,
}: {
  value: number;
  onChange: (n: number) => void;
  /** Credits per person, for the estimate. */
  costPerLead?: number;
  /** How many segments the number applies to (each finds this many). */
  segments?: number;
  /** Unused since the cap; kept so callers don't break. */
  reachable?: number;
  disabled?: boolean;
}) {
  const people = value * segments;
  const credits = costPerLead && people ? Math.round(people * costPerLead) : null;

  const pill = (on: boolean) =>
    cn(
      "h-8 rounded-full border px-3 text-[12px] font-medium transition disabled:opacity-50",
      on
        ? "border-gray-950 bg-gray-950 text-white dark:border-foreground dark:bg-foreground dark:text-background"
        : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-border dark:bg-card dark:text-foreground",
    );

  return (
    <div>
      <div role="radiogroup" aria-label="People to find" className="flex flex-wrap items-center gap-1.5">
        {SAMPLE_CHOICES.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} disabled={disabled} onClick={() => onChange(n)} className={pill(value === n)}>
            {n}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[12px] text-muted-foreground">
        {`${segments > 1 ? `${value.toLocaleString()} per segment, ` : ""}about ${people.toLocaleString()} people${credits ? ` · about ${credits.toLocaleString()} credits` : ""}. Each segment takes up to ${SAMPLE_MAX} people in total.`}
      </p>
    </div>
  );
}
