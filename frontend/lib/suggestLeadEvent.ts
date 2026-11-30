type EventLike = {
  id: string;
  start_date?: string | null;
  end_date?: string | null;
  timezone?: string | null;
};

/** The calendar day (YYYY-MM-DD) of `now` in `timeZone`; UTC when the zone is unknown. */
function dayIn(now: Date, timeZone?: string | null): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || "UTC" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

/**
 * The event a new lead was most likely captured at: one running today (in the event's own
 * timezone). When several are running, prefer the one in the user's timezone (where they are),
 * then the shortest. Returns null when nothing is on today.
 */
export function suggestLeadEvent<T extends EventLike>(
  events: T[],
  now: Date = new Date(),
  userTimeZone: string = browserTimeZone(),
): T | null {
  const running = events.filter((event) => {
    const start = (event.start_date || "").slice(0, 10);
    if (!start) return false;
    const end = (event.end_date || "").slice(0, 10) || start;
    const today = dayIn(now, event.timezone);
    return start <= today && today <= end;
  });
  if (!running.length) return null;
  const span = (event: T) => {
    const start = (event.start_date || "").slice(0, 10);
    const end = (event.end_date || "").slice(0, 10) || start;
    return Date.parse(end) - Date.parse(start);
  };
  return [...running].sort((a, b) => {
    const local = Number(b.timezone === userTimeZone) - Number(a.timezone === userTimeZone);
    return local || span(a) - span(b);
  })[0];
}
