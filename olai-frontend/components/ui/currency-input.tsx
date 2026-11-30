import * as React from "react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

export interface CurrencyInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange"
  > {
  symbol?: string;
  value: string;
  onValueChange: (value: string) => void;
}

/** Decimal amount field with a currency prefix, built on Shadcn Input. */
export function CurrencyInput({
  symbol = "$",
  value,
  onValueChange,
  className,
  disabled,
  readOnly,
  placeholder = "0.00",
  id,
  ...props
}: CurrencyInputProps) {
  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value.replace(/,/g, "");
    if (next === "" || /^\d*\.?\d{0,2}$/.test(next)) {
      onValueChange(next);
    }
  };

  return (
    <div className="relative">
      <span
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground"
        aria-hidden
      >
        {symbol}
      </span>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={handleChange}
        disabled={disabled}
        readOnly={readOnly}
        className={cn(
          "h-10 rounded-lg border-gray-200 bg-white pl-8 text-sm tabular-nums focus-visible:ring-primary/25 focus-visible:ring-offset-0 read-only:bg-gray-50",
          className,
        )}
        {...props}
      />
    </div>
  );
}
