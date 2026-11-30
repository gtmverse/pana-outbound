// @ts-nocheck
"use client";

import { useEffect, useState } from "react";
import { NumberInput } from "@/components/ui/number-input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { fetchExchangeRate, computeBaseAmount } from "@/lib/exchangeRate";
import { formatMoney } from "@/lib/formatMoney";

export default function ExpenseExchangeRateFields({
  workspaceId,
  currency,
  baseCurrency,
  amount,
  exchangeRate,
  onExchangeRateChange,
  manualOverride,
  onManualOverrideChange,
  rateSource,
  onRateSourceChange,
  manualRequired,
  onManualRequiredChange,
}) {
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!workspaceId || !currency || !baseCurrency) return;
    if (currency.toUpperCase() === baseCurrency.toUpperCase()) {
      onExchangeRateChange(1);
      onRateSourceChange("same_currency");
      onManualRequiredChange(false);
      onManualOverrideChange(false);
      return;
    }

    if (manualOverride) return;

    let cancelled = false;
    setLoading(true);
    fetchExchangeRate(workspaceId, currency, baseCurrency)
      .then(({ rate, source, manualRequired: manual }) => {
        if (cancelled) return;
        onExchangeRateChange(rate);
        onRateSourceChange(source);
        onManualRequiredChange(manual);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    workspaceId,
    currency,
    baseCurrency,
    manualOverride,
    onExchangeRateChange,
    onRateSourceChange,
    onManualRequiredChange,
    onManualOverrideChange,
  ]);

  if (!currency || currency.toUpperCase() === baseCurrency.toUpperCase()) {
    return null;
  }

  const basePreview = computeBaseAmount(amount, exchangeRate);

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-gray-200 bg-gray-50/80 p-3">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-sm text-muted-foreground">
          Exchange rate to {baseCurrency}
        </Label>
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        {!loading && rateSource === "auto" && (
          <span className="text-xs text-green-600">● auto</span>
        )}
        {!loading && rateSource === "frankfurter" && (
          <span className="text-xs text-green-600">● Frankfurter</span>
        )}
        {!loading && manualRequired && (
          <span className="text-xs text-amber-600">⚠ enter manually</span>
        )}
        {manualOverride && (
          <span className="text-xs text-blue-600">manual</span>
        )}
      </div>
      <NumberInput
        step="0.00000001"
        min={0}
        value={exchangeRate ?? ""}
        onChange={(e) => {
          const val = e.target.value === "" ? null : parseFloat(e.target.value);
          onExchangeRateChange(val);
          onManualOverrideChange(true);
          onRateSourceChange("manual");
        }}
        placeholder="e.g. 1.27"
        onWheel={(e) => e.currentTarget.blur()}
      />
      {basePreview != null && amount && (
        <p className="text-xs text-muted-foreground">
          ≈ {formatMoney(basePreview, baseCurrency)} in {baseCurrency}
        </p>
      )}
    </div>
  );
}
