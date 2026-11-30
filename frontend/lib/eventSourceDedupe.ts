/**
 * Dedupe curated directory events vs AI discovered events.
 * When both match, directory wins.
 */

export function normalizeEventName(name: string | null | undefined): string {
  return (name || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(20\d{2}|19\d{2})\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function eventYearFromDate(
  value: string | Date | null | undefined,
): string | null {
  if (!value) return null;
  const s = String(value).slice(0, 10);
  const m = s.match(/^(20\d{2}|19\d{2})/);
  return m ? m[1] : null;
}

/** Host and path only: scheme, www, trailing slash, query, and fragment removed. */
export function normalizeEventUrl(url: string | null | undefined): string {
  const raw = String(url || "").trim();
  if (!raw) return "";
  const scheme = raw.match(/^([a-z][a-z0-9+.-]*):/i);
  if (scheme && scheme[1].toLowerCase() !== "http" && scheme[1].toLowerCase() !== "https") {
    return "";
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(withScheme);
    let host = parsed.hostname.toLowerCase();
    if (host.startsWith("www.")) host = host.slice(4);
    if (!host.includes(".")) return "";
    const path = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    return `${host}${path}`;
  } catch {
    return "";
  }
}

type NameDateLike = {
  name?: string | null;
  event_name?: string | null;
  start_date?: string | Date | null;
  event_url?: string | null;
  source_url?: string | null;
  payload?: { event_url?: string | null; source_url?: string | null } | null;
};

function nameOf(row: NameDateLike): string {
  return normalizeEventName(row.name || row.event_name || "");
}

function urlOf(row: NameDateLike): string {
  return normalizeEventUrl(
    row.event_url ||
      row.source_url ||
      row.payload?.event_url ||
      row.payload?.source_url ||
      "",
  );
}

/** True when two events look like the same real-world event. */
export function eventsLikelySame(a: NameDateLike, b: NameDateLike): boolean {
  const ua = urlOf(a);
  const ub = urlOf(b);
  if (ua && ub && ua === ub) {
    const ya = eventYearFromDate(a.start_date);
    const yb = eventYearFromDate(b.start_date);
    if (!ya || !yb || ya === yb) return true;
  }

  const na = nameOf(a);
  const nb = nameOf(b);
  if (!na || !nb) return false;
  if (na !== nb && !na.includes(nb) && !nb.includes(na)) return false;

  const ya = eventYearFromDate(a.start_date);
  const yb = eventYearFromDate(b.start_date);
  if (ya && yb && ya !== yb) return false;
  return true;
}

/**
 * Drop AI/discovered rows that duplicate any curated directory row.
 * Directory list is unchanged; AI list is filtered.
 */
export function filterAiAgainstDirectory<
  TAi extends NameDateLike,
  TDir extends NameDateLike,
>(directoryRows: TDir[], aiRows: TAi[]): TAi[] {
  if (!directoryRows?.length) return aiRows || [];
  return (aiRows || []).filter(
    (ai) => !directoryRows.some((dir) => eventsLikelySame(dir, ai)),
  );
}
