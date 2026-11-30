/** #110 DateFormatter — ISO → human-readable event dates. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtDay(y: string, m: string, d: string) {
  const mi = parseInt(m, 10) - 1;
  return `${MONTHS[mi] || m} ${parseInt(d, 10)}, ${y}`;
}

export function formatDisplayDates(raw?: string | null): string {
  if (!raw?.trim()) return "";
  const matches = [...raw.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)];
  if (!matches.length) return raw.trim();

  if (matches.length === 1) {
    const [, y, m, d] = matches[0];
    return fmtDay(y, m, d);
  }

  const [, y1, m1, d1] = matches[0];
  const [, y2, m2, d2] = matches[1];
  const mi1 = parseInt(m1, 10) - 1;
  const mi2 = parseInt(m2, 10) - 1;

  if (y1 === y2 && m1 === m2) {
    return `${MONTHS[mi1]} ${parseInt(d1, 10)} – ${parseInt(d2, 10)}, ${y1}`;
  }
  return `${MONTHS[mi1]} ${parseInt(d1, 10)} – ${MONTHS[mi2]} ${parseInt(d2, 10)}, ${y2}`;
}
