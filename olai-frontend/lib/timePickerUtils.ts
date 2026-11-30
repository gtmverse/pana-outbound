export type TimeSuggestionInterval = 15 | 30;

/** Default popover interval for time suggestions across forms. */
export const DEFAULT_TIME_SUGGESTION_INTERVAL: TimeSuggestionInterval = 15;

export type TimeSlotOption = {
  value: string;
  label: string;
};

export function formatTime12Hour(time24: string): string {
  const [hourPart, minutePart] = time24.split(":");
  const hour = Number(hourPart);
  const minute = Number(minutePart);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return "";
  const period = hour >= 12 ? "pm" : "am";
  const hour12 = hour % 12 || 12;
  return `${hour12}:${String(minute).padStart(2, "0")}${period}`;
}

export function timeToMinutes(time24: string): number | null {
  const [hourPart, minutePart] = time24.split(":");
  const hour = Number(hourPart);
  const minute = Number(minutePart);
  if (
    Number.isNaN(hour) ||
    Number.isNaN(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return hour * 60 + minute;
}

export function minutesToTime24(totalMinutes: number): string {
  const normalized = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour = Math.floor(normalized / 60);
  const minute = normalized % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function generateTimeSlotOptions(
  intervalMinutes: TimeSuggestionInterval,
): TimeSlotOption[] {
  const slots: TimeSlotOption[] = [];
  for (let total = 0; total < 24 * 60; total += intervalMinutes) {
    const value = minutesToTime24(total);
    slots.push({ value, label: formatTime12Hour(value) });
  }
  return slots;
}

export function findNearestSlotIndex(
  time24: string,
  slots: readonly TimeSlotOption[],
): number {
  const target = timeToMinutes(time24);
  if (target == null || slots.length === 0) return 0;

  let bestIndex = 0;
  let bestDiff = Infinity;
  slots.forEach((slot, index) => {
    const minutes = timeToMinutes(slot.value);
    if (minutes == null) return;
    const diff = Math.abs(minutes - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIndex = index;
    }
  });
  return bestIndex;
}

/**
 * Filter preset slots by a partial time query.
 * Examples: "10" → 10am + 10pm; "10:3" → 10:30am/pm; "10p" → 10pm only.
 */
export function filterTimeSlotOptions(
  query: string,
  slots: readonly TimeSlotOption[],
): TimeSlotOption[] {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, "");
  if (!normalized) return [...slots];

  const parsed = normalized.match(/^(\d{1,2})(?::(\d{0,2}))?(a|am|p|pm)?$/);
  if (!parsed) {
    return slots.filter((slot) =>
      slot.label.toLowerCase().replace(/\s+/g, "").includes(normalized),
    );
  }

  const hourQuery = parsed[1];
  const minutePrefix = parsed[2] ?? "";
  const periodRaw = parsed[3];
  const period =
    periodRaw == null ? null : periodRaw.startsWith("a") ? "am" : "pm";
  const hourNum = Number(hourQuery);

  const matchesHourAndPeriod = (slot: TimeSlotOption) => {
    const total = timeToMinutes(slot.value);
    if (total == null) return false;
    const hour24 = Math.floor(total / 60);
    const hour12 = hour24 % 12 || 12;
    const slotPeriod = hour24 >= 12 ? "pm" : "am";

    const hourMatches =
      String(hour12).startsWith(hourQuery) ||
      (hourNum >= 0 && hourNum <= 23 && hour24 === hourNum);
    if (!hourMatches) return false;
    if (period && slotPeriod !== period) return false;
    return true;
  };

  const withMinutes = slots.filter((slot) => {
    if (!matchesHourAndPeriod(slot)) return false;
    if (minutePrefix === "") return true;
    const total = timeToMinutes(slot.value);
    if (total == null) return false;
    const minuteStr = String(total % 60).padStart(2, "0");
    return minuteStr.startsWith(minutePrefix);
  });

  // Mid-typing "10:2" may not hit a slot minute (e.g. 15-min grid) — keep hour matches.
  if (withMinutes.length === 0 && minutePrefix !== "") {
    return slots.filter(matchesHourAndPeriod);
  }
  return withMinutes;
}

export function parseFlexibleTimeInput(input: string): string | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;

  const twentyFourHour = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (twentyFourHour) {
    const hour = Number(twentyFourHour[1]);
    const minute = Number(twentyFourHour[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return minutesToTime24(hour * 60 + minute);
    }
    return null;
  }

  const twelveHour = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
  if (twelveHour) {
    let hour = Number(twelveHour[1]);
    const minute = twelveHour[2] ? Number(twelveHour[2]) : 0;
    const period = twelveHour[3];
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
    if (period === "am") {
      if (hour === 12) hour = 0;
    } else if (hour !== 12) {
      hour += 12;
    }
    return minutesToTime24(hour * 60 + minute);
  }

  return null;
}
