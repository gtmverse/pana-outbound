"use client";

import { Plus } from "lucide-react";
import { ConditionFilterRow } from "@/components/filters/ConditionFilterRow";
import {
  defaultOperatorForType,
  type FilterCondition,
  type FilterFieldDef,
} from "@/lib/filters/types";
import { cn } from "@/lib/utils";

type ConditionFilterBarProps = {
  fields: FilterFieldDef[];
  conditions: FilterCondition[];
  onChange: (next: FilterCondition[]) => void;
  className?: string;
  addLabel?: string;
};

function newCondition(fields: FilterFieldDef[]): FilterCondition {
  const field = fields[0];
  return {
    id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    field: field?.key || "company",
    operator: field ? defaultOperatorForType(field.type) : "contains",
    value: "",
  };
}

export function ConditionFilterBar({
  fields,
  conditions,
  onChange,
  className,
  addLabel = "Add filter",
}: ConditionFilterBarProps) {
  if (!fields.length) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {conditions.map((condition, index) => (
        <ConditionFilterRow
          key={condition.id}
          fields={fields}
          condition={condition}
          onChange={(next) => {
            const copy = [...conditions];
            copy[index] = next;
            onChange(copy);
          }}
          onRemove={() => {
            onChange(conditions.filter((_, i) => i !== index));
          }}
        />
      ))}
      <button
        type="button"
        onClick={() => onChange([...conditions, newCondition(fields)])}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-gray-500 text-gray-500 transition-colors hover:border-gray-400 hover:bg-gray-50 hover:text-gray-800"
        aria-label={addLabel}
        title={addLabel}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
