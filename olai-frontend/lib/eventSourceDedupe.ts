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

type NameDateLike = {
  name?: string | null;
  event_name?: string | null;
  start_date?: string | Date | null;
};

function nameOf(row: NameDateLike): string {
  return normalizeEventName(row.name || row.event_name || "");
}

/** True when two events look like the same real-world event. */
export function eventsLikelySame(a: NameDateLike, b: NameDateLike): boolean {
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
