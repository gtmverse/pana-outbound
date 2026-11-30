import { Label } from "@/components/ui/label";
import { TimePicker } from "@/components/ui/time-picker";
import { TimezoneSelect } from "@/components/ui/timezone-select";
import { DEFAULT_TIME_SUGGESTION_INTERVAL } from "@/lib/timePickerUtils";
import { DEFAULT_TIMEZONE } from "@/lib/timezoneOptions";
import { cn } from "@/lib/utils";

export const DEFAULT_SEND_WINDOW_START = "09:00:00";
export const DEFAULT_SEND_WINDOW_END = "17:00:00";
/** Python weekday ints: Mon=0 … Sun=6 */
export const DEFAULT_SEND_WEEKDAYS = [0, 1, 2, 3, 4];

const WEEKDAY_OPTIONS = [
  { value: 0, label: "Mon" },
  { value: 1, label: "Tue" },
  { value: 2, label: "Wed" },
  { value: 3, label: "Thu" },
  { value: 4, label: "Fri" },
  { value: 5, label: "Sat" },
  { value: 6, label: "Sun" },
] as const;

function timeInputValue(value: string | null | undefined, fallback = "09:00") {
  if (!value) return fallback;
  return String(value).slice(0, 5);
}

function formatClock(value: string | null | undefined, fallback: string) {
  const raw = timeInputValue(value, fallback);
  const [hStr, mStr] = raw.split(":");
  let h = Number(hStr);
  const m = mStr || "00";
  if (!Number.isFinite(h)) return raw;
  const suffix = h >= 12 ? "pm" : "am";
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m}${suffix}`;
}

function weekdaySummary(weekdays: number[]) {
  const set = new Set(weekdays);
  const monFri = [0, 1, 2, 3, 4].every((d) => set.has(d)) && set.size === 5;
  if (monFri) return "Mon–Fri";
  const labels = WEEKDAY_OPTIONS.filter((d) => set.has(d.value)).map(
    (d) => d.label,
  );
  return labels.length ? labels.join(", ") : "No days";
}

function timezoneShort(tz: string) {
  const parts = String(tz || "").split("/");
  return parts[parts.length - 1]?.replace(/_/g, " ") || tz;
}

function normalizeWeekdays(value?: number[] | null): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    return [...DEFAULT_SEND_WEEKDAYS];
  }
  const cleaned = [
    ...new Set(
      value
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
    ),
  ].sort((a, b) => a - b);
  return cleaned.length > 0 ? cleaned : [...DEFAULT_SEND_WEEKDAYS];
}

type SchedulePatch = {
  timezone?: string;
  send_window_start?: string;
  send_window_end?: string;
  send_weekdays?: number[];
};

type SequenceSendScheduleProps = {
  type?: "email" | "whatsapp";
  timezone?: string | null;
  sendWindowStart?: string | null;
  sendWindowEnd?: string | null;
  sendWeekdays?: number[] | null;
  canManage?: boolean;
  subtitle?: string;
  /** panel = column card (Variation B); default = standalone card */
  variant?: "default" | "panel";
  className?: string;
  onLocalChange: (patch: SchedulePatch) => void;
  onSave: (patch: SchedulePatch) => void | Promise<void>;
};

/**
 * Timezone, weekdays, and daily send window for sequence outreach.
 */
export function SequenceSendSchedule({
  type = "email",
  timezone,
  sendWindowStart,
  sendWindowEnd,
  sendWeekdays,
  canManage = false,
  subtitle,
  variant = "default",
  className,
  onLocalChange,
  onSave,
}: SequenceSendScheduleProps) {
  const tz = timezone || DEFAULT_TIMEZONE;
  const start = sendWindowStart || DEFAULT_SEND_WINDOW_START;
  const end = sendWindowEnd || DEFAULT_SEND_WINDOW_END;
  const weekdays = normalizeWeekdays(sendWeekdays);
  const selected = new Set(weekdays);
  const isPanel = variant === "panel";
  const summary = `Sends ${weekdaySummary(weekdays)} · ${formatClock(start, "09:00")}–${formatClock(end, "17:00")} · ${timezoneShort(tz)}`;

  const toggleDay = (day: number) => {
    if (!canManage) return;
    const next = selected.has(day)
      ? weekdays.filter((d) => d !== day)
      : [...weekdays, day].sort((a, b) => a - b);
    // Keep at least one day selected.
    if (next.length === 0) return;
    onLocalChange({ send_weekdays: next });
    void onSave({ send_weekdays: next });
  };

  return (
    <div
      className={cn(
        "rounded-xl border border-record-detail-border bg-white p-4 sm:p-5 space-y-4 h-full",
        !isPanel && "sm:p-6",
        className,
      )}
    >
      <div>
        <h2 className="text-base font-semibold text-gray-900">Send schedule</h2>
        <p className="text-sm text-muted-foreground">
          {subtitle
            ? subtitle
            : type === "whatsapp"
              ? "Messages go out only on selected weekdays during this daily window. If a trigger happens outside this window, the message will wait until the next available slot."
              : "Emails go out only on selected weekdays during this daily window. Step delays land on the next open slot if they fall outside it."}
        </p>
      </div>

      {isPanel ? (
        <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          {summary}
        </p>
      ) : null}

      <div className={cn("grid gap-4", isPanel ? "grid-cols-1" : "sm:grid-cols-2")}>
        <div className={cn("space-y-2", !isPanel && "sm:col-span-2 max-w-md")}>
          <Label>Timezone</Label>
          <TimezoneSelect
            value={tz}
            disabled={!canManage}
            onValueChange={(value) => {
              onLocalChange({ timezone: value });
              if (canManage) void onSave({ timezone: value });
            }}
          />
        </div>
        <div className={cn("space-y-2", !isPanel && "sm:col-span-2")}>
          <Label>Send on</Label>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAY_OPTIONS.map((day) => {
              const active = selected.has(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  disabled={!canManage}
                  aria-pressed={active}
                  onClick={() => toggleDay(day.value)}
                  className={cn(
                    "h-9 min-w-11 rounded-md border px-2.5 text-sm font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background text-muted-foreground hover:bg-muted",
                    !canManage && "cursor-not-allowed opacity-50",
                  )}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
          {!isPanel ? (
            <p className="text-xs text-muted-foreground">
              Default is Mon–Fri. At least one day must stay selected.
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label>Send window start</Label>
          <TimePicker
            disabled={!canManage}
            value={timeInputValue(start, "09:00")}
            suggestionInterval={DEFAULT_TIME_SUGGESTION_INTERVAL}
            onChange={(value) => {
              const next = `${value}:00`;
              onLocalChange({ send_window_start: next });
              if (canManage) void onSave({ send_window_start: next });
            }}
          />
        </div>
        <div className="space-y-2">
          <Label>Send window end</Label>
          <TimePicker
            disabled={!canManage}
            value={timeInputValue(end, "17:00")}
            suggestionInterval={DEFAULT_TIME_SUGGESTION_INTERVAL}
            onChange={(value) => {
              const next = `${value}:00`;
              onLocalChange({ send_window_end: next });
              if (canManage) void onSave({ send_window_end: next });
            }}
          />
        </div>
      </div>
    </div>
  );
}
