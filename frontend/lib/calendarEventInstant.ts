/**
 * Workspace events store a calendar date, a clock time, and an IANA timezone.
 * `start_datetime` / `end_datetime` are that moment. The calendar must receive
 * an absolute instant. A bare `2026-10-20T09:00:00` is read as UTC, so a 9:00
 * AM India event shows as 2:30 PM.
 */

export type CalendarDisplayZone = "local" | "UTC";

function pad(n: number) {
  return String(Math.abs(Math.trunc(n))).padStart(2, "0");
}

function hasClockTime(time: unknown): time is string {
  return typeof time === "string" && time.trim().length > 0;
}

function normalizeClock(time: string) {
  const value = time.trim();
  return value.length === 5 ? `${value}:00` : value;
}

function zoneOffsetMinutes(timeZone: string, instant: Date): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(instant);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  let hour = get("hour");
  if (hour === 24) hour = 0;
  const asUTC = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    hour,
    get("minute"),
    get("second"),
  );
  return Math.round((asUTC - instant.getTime()) / 60000);
}

/** `+05:30` for the timezone that owns this wall-clock time. */
export function offsetSuffixForWallClock(
  date: string,
  time: string,
  timeZone: string,
): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(time);
  if (!dateMatch || !timeMatch) return "Z";

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] || 0);
  const zone = timeZone.trim() || "UTC";

  try {
    Intl.DateTimeFormat(undefined, { timeZone: zone });
    const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    let offset = zoneOffsetMinutes(zone, guess);
    offset = zoneOffsetMinutes(
      zone,
      new Date(guess.getTime() - offset * 60_000),
    );
    const sign = offset >= 0 ? "+" : "-";
    return `${sign}${pad(offset / 60)}:${pad(offset % 60)}`;
  } catch {
    return "Z";
  }
}

function wallClockIso(
  date: string | null | undefined,
  time: string | null | undefined,
  timeZone: string | null | undefined,
): string | null {
  if (!date) return null;
  if (!hasClockTime(time)) return date;
  const clock = normalizeClock(time);
  return `${date}T${clock}${offsetSuffixForWallClock(date, clock, timeZone || "UTC")}`;
}

function absoluteInstant(value: unknown): string | null {
  if (typeof value !== "string" || !value.includes("T")) return null;
  return value;
}

export function workspaceCalendarRange(event: {
  start_date?: string | null;
  end_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  start_datetime?: string | null;
  end_datetime?: string | null;
  timezone?: string | null;
}): { start: string | null; end: string | null; allDay: boolean } {
  const zone = event.timezone;
  if (!hasClockTime(event.start_time)) {
    return {
      start: event.start_date ?? null,
      end: event.end_date || event.start_date || null,
      allDay: true,
    };
  }

  const start =
    absoluteInstant(event.start_datetime) ||
    wallClockIso(event.start_date, event.start_time, zone);
  const end = hasClockTime(event.end_time)
    ? absoluteInstant(event.end_datetime) ||
      wallClockIso(event.end_date || event.start_date, event.end_time, zone)
    : event.end_date || event.start_date || null;

  return { start, end, allDay: false };
}
