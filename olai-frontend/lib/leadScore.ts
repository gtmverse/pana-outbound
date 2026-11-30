/** Parse lead score form input; empty means unset (null). */
export function parseLeadScoreInput(value: string | number | null | undefined): number | null {
  if (value === "" || value == null) return null;
  const n = typeof value === "number" ? value : parseInt(String(value), 10);
  if (Number.isNaN(n)) return null;

  if (n < 0 || n > 100) return null;
  return n;
}

/** Display string for tables/overview; null/undefined shows as unset. */
export function formatLeadScoreDisplay(
  score: number | null | undefined,
  unsetLabel = "—",
): string {
  return typeof score === "number" ? String(score) : unsetLabel;
}
