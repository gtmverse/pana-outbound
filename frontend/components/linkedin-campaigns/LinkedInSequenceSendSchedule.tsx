import React from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { TimePicker } from "@/components/ui/time-picker";
import { TimezoneSelect } from "@/components/ui/timezone-select";
import { cn } from "@/lib/utils";

const WEEKDAY_OPTIONS = [
  { value: 0, label: "Mon" },
  { value: 1, label: "Tue" },
  { value: 2, label: "Wed" },
  { value: 3, label: "Thu" },
  { value: 4, label: "Fri" },
  { value: 5, label: "Sat" },
  { value: 6, label: "Sun" },
] as const;

export type LinkedInSchedulePatch = {
  timezone?: string;
  send_window_start?: string;
  send_window_end?: string;
  send_weekdays?: number[];
  send_days?: string[];
  start_date?: string;
  end_date?: string;
  min_delay_minutes?: number;
  max_delay_minutes?: number;
};

/** Matches MAX_ACTION_DELAY_MINUTES in the backend serializer. */
export const MAX_ACTION_DELAY_MINUTES = 1440;
export const DEFAULT_MIN_DELAY_MINUTES = 10;
export const DEFAULT_MAX_DELAY_MINUTES = 25;

type LinkedInSequenceSendScheduleProps = {
  timezone?: string;
  sendWindowStart?: string;
  sendWindowEnd?: string;
  sendWeekdays?: number[];
  startDate?: string;
  endDate?: string;
  minDelayMinutes?: number;
  maxDelayMinutes?: number;
  canManage?: boolean;
  onChange: (patch: LinkedInSchedulePatch) => void;
};

function clampDelay(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_ACTION_DELAY_MINUTES, Math.max(1, Math.round(value)));
}

export function LinkedInSequenceSendSchedule({
  timezone = "Asia/Kolkata",
  sendWindowStart = "10:00",
  sendWindowEnd = "11:00",
  sendWeekdays = [0, 1, 2, 3, 4],
  startDate = new Date().toISOString().split("T")[0],
  endDate = "",
  minDelayMinutes = DEFAULT_MIN_DELAY_MINUTES,
  maxDelayMinutes = DEFAULT_MAX_DELAY_MINUTES,
  canManage = true,
  onChange,
}: LinkedInSequenceSendScheduleProps) {
  const selectedDays = new Set(sendWeekdays);

  // Typed text is held locally and only sent on blur, so a half-typed value
  // (e.g. "1" on the way to "15") never reaches pages that save on change.
  const [minDraft, setMinDraft] = React.useState(String(minDelayMinutes));
  const [maxDraft, setMaxDraft] = React.useState(String(maxDelayMinutes));
  React.useEffect(() => setMinDraft(String(minDelayMinutes)), [minDelayMinutes]);
  React.useEffect(() => setMaxDraft(String(maxDelayMinutes)), [maxDelayMinutes]);

  const commitDelays = (which: "min" | "max") => {
    let lo = clampDelay(Number(minDraft));
    let hi = clampDelay(Number(maxDraft));
    // Keep min <= max by moving the other bound, not the one just edited.
    if (lo > hi) {
      if (which === "min") hi = lo;
      else lo = hi;
    }
    setMinDraft(String(lo));
    setMaxDraft(String(hi));
    if (lo === minDelayMinutes && hi === maxDelayMinutes) return;
    onChange({ min_delay_minutes: lo, max_delay_minutes: hi });
  };

  const toggleDay = (day: number) => {
    if (!canManage) return;
    const next = selectedDays.has(day)
      ? sendWeekdays.filter((d) => d !== day)
      : [...sendWeekdays, day].sort((a, b) => a - b);
    if (next.length === 0) return;
    onChange({ send_weekdays: next });
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-6 space-y-6 shadow-xs">
      <div>
        <h2 className="text-base font-bold text-foreground">
          Campaign Send Window & Schedule
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Select your campaign send window and active sending days. Each LinkedIn account waits a random time within your delay range between actions, and never goes over its daily limits.
        </p>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        {/* Campaign Timezone */}
        <div className="space-y-2 sm:col-span-2">
          <Label className="text-xs font-semibold text-foreground">
            Campaign Timezone
          </Label>
          <TimezoneSelect
            value={timezone}
            disabled={!canManage}
            onValueChange={(value) => onChange({ timezone: value })}
          />
          <p className="text-[11px] text-muted-foreground">
            All send windows and scheduled execution times use this campaign timezone.
          </p>
        </div>

        {/* Start Date & End Date */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">
            Start Date
          </Label>
          <Input
            type="date"
            disabled={!canManage}
            value={startDate}
            onChange={(e) => onChange({ start_date: e.target.value })}
            className="rounded-xl text-xs"
          />
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">
            End Date (Optional)
          </Label>
          <Input
            type="date"
            disabled={!canManage}
            value={endDate}
            onChange={(e) => onChange({ end_date: e.target.value })}
            className="rounded-xl text-xs"
            placeholder="No end date"
          />
        </div>

        {/* Allowed Send Days */}
        <div className="space-y-2 sm:col-span-2">
          <Label className="text-xs font-semibold text-foreground">
            Sending Days
          </Label>
          <div className="flex flex-wrap gap-2">
            {WEEKDAY_OPTIONS.map((day) => {
              const active = selectedDays.has(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  disabled={!canManage}
                  onClick={() => toggleDay(day.value)}
                  className={cn(
                    "h-9 px-4 rounded-xl border text-xs font-bold transition-all",
                    active
                      ? "border-orange-500 bg-orange-500 text-white shadow-xs"
                      : "border-input bg-background text-muted-foreground hover:bg-accent",
                    !canManage && "cursor-not-allowed opacity-50",
                  )}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Unselected days (e.g. weekends) are automatically skipped.
          </p>
        </div>

        {/* Daily Send Window */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">
            Send Start Time
          </Label>
          <TimePicker
            disabled={!canManage}
            value={sendWindowStart.slice(0, 5)}
            onChange={(val) => onChange({ send_window_start: val })}
          />
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">
            Send End Time
          </Label>
          <TimePicker
            disabled={!canManage}
            value={sendWindowEnd.slice(0, 5)}
            onChange={(val) => onChange({ send_window_end: val })}
          />
        </div>

        {/* Delay between actions */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">
            Minimum Delay (minutes)
          </Label>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_ACTION_DELAY_MINUTES}
            disabled={!canManage}
            value={minDraft}
            onChange={(e) => setMinDraft(e.target.value)}
            onBlur={() => commitDelays("min")}
            className="rounded-xl text-xs"
          />
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">
            Maximum Delay (minutes)
          </Label>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_ACTION_DELAY_MINUTES}
            disabled={!canManage}
            value={maxDraft}
            onChange={(e) => setMaxDraft(e.target.value)}
            onBlur={() => commitDelays("max")}
            className="rounded-xl text-xs"
          />
        </div>
        <p className="text-[11px] text-muted-foreground sm:col-span-2 -mt-3">
          Time between two actions on the same LinkedIn account is picked at random in this range.
          Actions that don&apos;t fit before the send end time move to the next sending day.
        </p>
      </div>
    </div>
  );
}
