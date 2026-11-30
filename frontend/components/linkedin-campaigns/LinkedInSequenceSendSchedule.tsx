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
};

type LinkedInSequenceSendScheduleProps = {
  timezone?: string;
  sendWindowStart?: string;
  sendWindowEnd?: string;
  sendWeekdays?: number[];
  startDate?: string;
  endDate?: string;
  canManage?: boolean;
  onChange: (patch: LinkedInSchedulePatch) => void;
};

export function LinkedInSequenceSendSchedule({
  timezone = "Asia/Kolkata",
  sendWindowStart = "10:00",
  sendWindowEnd = "11:00",
  sendWeekdays = [0, 1, 2, 3, 4],
  startDate = new Date().toISOString().split("T")[0],
  endDate = "",
  canManage = true,
  onChange,
}: LinkedInSequenceSendScheduleProps) {
  const selectedDays = new Set(sendWeekdays);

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
          Select your campaign send window and active sending days. Delays between actions are automatically calculated based on your send window and account global daily limits.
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
      </div>
    </div>
  );
}
