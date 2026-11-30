"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  OPERATOR_LABELS,
  type FilterOperator,
} from "@/lib/filters/types";

type OperatorSelectProps = {
  value: FilterOperator;
  operators: FilterOperator[];
  onChange: (next: FilterOperator) => void;
  /** Per-field wording overrides (see FilterFieldDef.operatorLabels). */
  labels?: Partial<Record<FilterOperator, string>>;
  className?: string;
};

export function OperatorSelect({
  value,
  operators,
  onChange,
  labels,
  className,
}: OperatorSelectProps) {
  const [open, setOpen] = useState(false);
  const labelFor = (op: FilterOperator) =>
    labels?.[op] || OPERATOR_LABELS[op] || op;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-8 shrink-0 items-center px-2 text-sm text-gray-700 outline-none transition-colors hover:bg-gray-50",
            open && "bg-white ring-2 ring-inset ring-blue-500",
            className,
          )}
        >
          {labelFor(value)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 p-1" sideOffset={6}>
        <ul className="max-h-64 overflow-y-auto py-0.5">
          {operators.map((op) => {
            const selected = op === value;
            return (
              <li key={op}>
                <button
                  type="button"
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm text-gray-800 hover:bg-gray-50",
                    selected && "bg-gray-100",
                  )}
                  onClick={() => {
                    onChange(op);
                    setOpen(false);
                  }}
                >
                  <span>{labelFor(op)}</span>
                  {selected ? (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-gray-900 text-white">
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                  ) : (
                    <span className="h-5 w-5" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
