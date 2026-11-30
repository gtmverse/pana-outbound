"use client";

import { formatMoney } from "@/lib/formatMoney";

export interface CurrencyBreakdownItem {
  currency: string;
  total_original: number;
  total_base: number;
  count: number;
  is_base: boolean;
}

interface CurrencyBreakdownProps {
  breakdown: CurrencyBreakdownItem[];
  baseCurrency: string;
  totalBase: number;
  /** Show even with a single currency when mixed/unconverted warnings apply */
  forceShow?: boolean;
}

export function CurrencyBreakdown({
  breakdown,
  baseCurrency,
  totalBase,
  forceShow = false,
}: CurrencyBreakdownProps) {
  if (!breakdown?.length) return null;
  const hasForeign = breakdown.some(
    (item) => !item.is_base && item.currency !== baseCurrency,
  );
  if (!forceShow && !hasForeign && breakdown.length <= 1) return null;

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-gray-100 bg-gray-50/60 p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Currency breakdown
      </p>
      {breakdown.map((item) => {
        const pct =
          totalBase > 0
            ? Math.round((item.total_base / totalBase) * 100)
            : 0;

        return (
          <div
            key={item.currency}
            className="flex items-center justify-between gap-3 text-xs"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary/60"
                  style={{ width: `${Math.min(pct, 100)}%` }}
                />
              </div>
              <span className="shrink-0 font-medium">{item.currency}</span>
              <span className="truncate text-muted-foreground">
                {formatMoney(item.total_original, item.currency)}
              </span>
            </div>
            <div className="shrink-0 text-muted-foreground">
              {item.is_base
                ? `${pct}%`
                : `≈ ${formatMoney(item.total_base, baseCurrency)} · ${pct}%`}
            </div>
          </div>
        );
      })}
    </div>
  );
}
