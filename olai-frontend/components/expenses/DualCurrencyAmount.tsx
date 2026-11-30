"use client";

import { formatMoney } from "@/lib/formatMoney";
import { cn } from "@/lib/utils";

type DualCurrencyAmountProps = {
  originalAmount: number | string | null | undefined;
  originalCurrency: string;
  baseAmount?: number | string | null | undefined;
  baseCurrency: string;
  className?: string;
  primaryClassName?: string;
  secondaryClassName?: string;
  align?: "start" | "end";
  unconverted?: boolean;
};

/**
 * Primary line: original currency. Secondary: ≈ base when currencies differ.
 */
export function DualCurrencyAmount({
  originalAmount,
  originalCurrency,
  baseAmount,
  baseCurrency,
  className,
  primaryClassName,
  secondaryClassName,
  align = "start",
  unconverted = false,
}: DualCurrencyAmountProps) {
  const origCur = (originalCurrency || "USD").toUpperCase();
  const baseCur = (baseCurrency || origCur).toUpperCase();
  const showBase =
    origCur !== baseCur &&
    (baseAmount != null || unconverted);

  return (
    <div
      className={cn(
        "flex flex-col gap-0.5",
        align === "end" ? "items-end" : "items-start",
        className,
      )}
    >
      <span className={cn("tabular-nums", primaryClassName)}>
        {formatMoney(originalAmount, origCur)}
      </span>
      {showBase ? (
        unconverted || baseAmount == null ? (
          <span
            className={cn(
              "text-xs font-normal text-amber-600",
              secondaryClassName,
            )}
          >
            rate needed
          </span>
        ) : (
          <span
            className={cn(
              "text-xs font-normal text-muted-foreground",
              secondaryClassName,
            )}
          >
            ≈ {formatMoney(baseAmount, baseCur)}
          </span>
        )
      ) : null}
    </div>
  );
}

/**
 * Rollup amounts (spent, committed, remaining) are always in workspace base.
 */
export function BaseCurrencyAmount({
  amount,
  baseCurrency,
  className,
}: {
  amount: number | string | null | undefined;
  baseCurrency: string;
  className?: string;
}) {
  return (
    <span className={cn("tabular-nums", className)}>
      {formatMoney(amount, baseCurrency || "USD")}
    </span>
  );
}
