import { getCurrencySymbol } from "./currencyDisplay";

export type CurrencyCatalogEntry = {
  code: string;
  symbol?: string;
  format?: string;
  decimal_places?: number | null;
};

function findCatalogEntry(
  code: string,
  catalog?: CurrencyCatalogEntry[] | Record<string, CurrencyCatalogEntry>,
): CurrencyCatalogEntry | undefined {
  if (!catalog) return undefined;
  if (Array.isArray(catalog)) {
    return catalog.find((c) => c.code?.toUpperCase() === code);
  }
  return catalog[code];
}

function formatNumber(
  n: number,
  decimals: number | undefined,
): string {
  return n.toLocaleString(undefined, {
    minimumFractionDigits: decimals ?? 2,
    maximumFractionDigits: decimals ?? 2,
  });
}

/**
 * Format a monetary amount using ISO code and optional workspace currency catalog.
 */
export function formatMoney(
  amount: number | string | null | undefined,
  currencyCode = "USD",
  catalog?: CurrencyCatalogEntry[] | Record<string, CurrencyCatalogEntry>,
): string {
  const code =
    currencyCode && String(currencyCode).trim().length === 3
      ? String(currencyCode).trim().toUpperCase()
      : "USD";
  const n = Number(amount);
  if (!Number.isFinite(n)) {
    return formatMoney(0, code, catalog);
  }

  const entry = findCatalogEntry(code, catalog);
  const decimals =
    entry?.decimal_places != null && entry.decimal_places >= 0
      ? entry.decimal_places
      : undefined;

  const fmt = entry?.format || "auto";
  const symbol = entry?.symbol?.trim() || getCurrencySymbol(code);
  const formattedNumber = formatNumber(n, decimals);

  if (fmt === "symbol_before") {
    return `${symbol}${formattedNumber}`;
  }
  if (fmt === "symbol_after") {
    return `${formattedNumber} ${symbol}`;
  }
  if (fmt === "code_prefix") {
    return `${code} ${formattedNumber}`;
  }

  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      minimumFractionDigits: decimals ?? 2,
      maximumFractionDigits: decimals ?? 2,
    }).format(n);
  } catch {
    return `${code} ${formattedNumber}`;
  }
}

/** Compact formatter for dashboards (no decimals by default). */
export function formatMoneyCompact(
  amount: number | string | null | undefined,
  currencyCode = "USD",
  catalog?: CurrencyCatalogEntry[] | Record<string, CurrencyCatalogEntry>,
): string {
  const code =
    currencyCode && String(currencyCode).trim().length === 3
      ? String(currencyCode).trim().toUpperCase()
      : "USD";
  const n = Number(amount);
  if (!Number.isFinite(n)) {
    return formatMoneyCompact(0, code, catalog);
  }

  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      maximumFractionDigits: 0,
      minimumFractionDigits: 0,
    }).format(n);
  } catch {
    return formatMoney(amount, code, catalog);
  }
}
