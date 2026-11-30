/**
 * Normalize workspace currency rows into an uppercase code set.
 * Empty list → treat as unknown (caller should not warn until loaded).
 */
export function workspaceCurrencyCodeSet(
  currencies: Array<{ code?: string }> | null | undefined,
): Set<string> {
  const codes = (Array.isArray(currencies) ? currencies : [])
    .map((c) => (c?.code || "").trim().toUpperCase())
    .filter(Boolean);
  return new Set(codes);
}

export function isWorkspaceCurrencyEnabled(
  currencies: Array<{ code?: string }> | null | undefined,
  code: string | null | undefined,
): boolean {
  const normalized = (code || "").trim().toUpperCase();
  if (!normalized) return true;
  const enabled = workspaceCurrencyCodeSet(currencies);
  if (enabled.size === 0) return true;
  return enabled.has(normalized);
}
