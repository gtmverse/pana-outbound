"use client";

/**
 * How many people Scout finds (and Quill writes to) before a mailbox is
 * connected. Each person costs credits, so the choice shows what it spends.
 */

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export const SAMPLE_CHOICES = [10, 25, 50, 100, 250] as const;
export const SAMPLE_MAX = 5000;

export function sampleLabel(n: number | null | undefined) {
  return n === 0 ? "Everyone in the segment" : `${(n ?? 10).toLocaleString()} people`;
}

export function SampleSizePicker({
  value,
  onChange,
  costPerLead,
  segments = 1,
  reachable,
  disabled,
}: {
  value: number;
  onChange: (n: number) => void;
  /** Credits per person, for the estimate. */
  costPerLead?: number;
  /** How many segments the number applies to (each finds this many). */
  segments?: number;
  /** About how many people the segments hold (for "Everyone"). */
  reachable?: number;
  disabled?: boolean;
}) {
  const preset = value === 0 || (SAMPLE_CHOICES as readonly number[]).includes(value);
  const [custom, setCustom] = useState(preset ? "" : String(value));
  useEffect(() => {
    if (!preset) setCustom(String(value));
  }, [value, preset]);

  const people = value === 0 ? reachable : value * segments;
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
          <button key={n} type="button" role="radio" aria-checked={value === n} disabled={disabled} onClick={() => { setCustom(""); onChange(n); }} className={pill(value === n)}>
            {n}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={value === 0} disabled={disabled} onClick={() => { setCustom(""); onChange(0); }} className={pill(value === 0)}>
          Everyone
        </button>
        <label className={cn("flex h-8 items-center gap-1.5 rounded-full border pl-3 pr-1 text-[12px]", !preset ? "border-gray-950 dark:border-foreground" : "border-gray-200 dark:border-border")}>
          <span className="text-gray-500">Other</span>
          <input
            type="number"
            min={1}
            max={SAMPLE_MAX}
            inputMode="numeric"
            value={custom}
            disabled={disabled}
            placeholder="e.g. 400"
            aria-label="Other number of people"
            onChange={(e) => {
              setCustom(e.target.value);
              const n = Math.floor(Number(e.target.value));
              if (n >= 1) onChange(Math.min(n, SAMPLE_MAX));
            }}
            className="h-6 w-20 rounded-full bg-transparent px-1 text-[12px] font-medium outline-none"
          />
        </label>
      </div>
      <p className={cn("mt-2 text-[12px]", value === 0 ? "text-amber-800" : "text-muted-foreground")}>
        {value === 0
          ? `Scout keeps going until the segment runs out of people, your credits run out or a budget stops it${credits ? `: up to about ${credits.toLocaleString()} credits` : ""}.`
          : `${segments > 1 ? `${value.toLocaleString()} per segment, ` : ""}about ${(people ?? 0).toLocaleString()} people${credits ? ` · about ${credits.toLocaleString()} credits` : ""}. Found over the next runs, then it waits for a mailbox.`}
      </p>
    </div>
  );
}
