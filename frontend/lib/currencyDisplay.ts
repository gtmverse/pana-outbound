/**
 * English currency names and symbols for ISO 4217 codes (via Intl).
 */

export function getCurrencyEnglishName(code: string): string {
  if (!code || code.length !== 3) return "";
  try {
    if (typeof Intl !== "undefined" && "DisplayNames" in Intl) {
      const dn = new Intl.DisplayNames(["en"], { type: "currency" });
      const name = dn.of(code.toUpperCase());
      return name && typeof name === "string" ? name : "";
    }
  } catch {
    /* ignore */
  }
  return "";
}

/**
 * Typical symbol for display (e.g. $, €, ₹). Uses Intl; may match the code for some currencies.
 */
export function getCurrencySymbol(code: string): string {
  const c = (code || "").trim().toUpperCase();
  if (c.length !== 3) return "";
  try {
    if (typeof Intl === "undefined" || !("NumberFormat" in Intl)) return c;
    for (const display of ["narrowSymbol", "symbol", "code"] as const) {
      const fmt = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: c,
        currencyDisplay: display,
      });
      const parts = fmt.formatToParts(0);
      const cur = parts.find((p) => p.type === "currency");
      const v = cur?.value?.trim();
      if (v) return v;
    }
  } catch {
    /* ignore */
  }
  return c;
}

/** e.g. "AED - UAE Dirham (د.إ)" — includes symbol when distinct from the code */
export function formatCurrencyCodeLabel(code: string): string {
  const c = (code || "").trim().toUpperCase();
  if (c.length !== 3) return "";
  const name = getCurrencyEnglishName(c);
  const sym = getCurrencySymbol(c);
  const base = name ? `${c} - ${name}` : c;
  if (!sym || sym === c) return base;
  return `${base} (${sym})`;
}

export function buildCurrencyCodeOptions(codes: string[]) {
  return codes.map((code) => ({
    code,
    label: formatCurrencyCodeLabel(code),
  }));
}
