"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OperatorSelect } from "@/components/filters/OperatorSelect";
import { leadFieldIcon } from "@/lib/filters/leadFields";
import {
  defaultOperatorForType,
  operatorNeedsValue,
  type FilterCondition,
  type FilterFieldDef,
  type FilterOperator,
} from "@/lib/filters/types";
import { cn } from "@/lib/utils";

type ConditionFilterRowProps = {
  fields: FilterFieldDef[];
  condition: FilterCondition;
  onChange: (next: FilterCondition) => void;
  onRemove: () => void;
  className?: string;
};

const segmentDivider = "border-l border-gray-200";
const bareControl =
  "h-8 border-0 bg-transparent shadow-none focus:ring-0 focus-visible:ring-0 focus-visible:ring-offset-0";

export function ConditionFilterRow({
  fields,
  condition,
  onChange,
  onRemove,
  className,
}: ConditionFilterRowProps) {
  const fieldDef =
    fields.find((f) => f.key === condition.field) || fields[0] || null;

  const operators = fieldDef?.operators || ["contains"];
  const needsValue = operatorNeedsValue(condition.operator);
  const Icon = leadFieldIcon(fieldDef?.icon);
  const isSelectValue =
    fieldDef?.type === "select" && Boolean(fieldDef.options?.length);
  const isFreeText =
    needsValue && !isSelectValue && fieldDef?.type !== "date";

  const [draft, setDraft] = useState(condition.value);

  useEffect(() => {
    setDraft(condition.value);
  }, [condition.value, condition.field, condition.operator]);

  useEffect(() => {
    if (!isFreeText) return;
    if (draft === condition.value) return;
    const t = window.setTimeout(() => {
      onChange({ ...condition, value: draft });
    }, 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- commit draft only
  }, [draft, isFreeText]);

  const valuePlaceholder = useMemo(() => {
    if (!fieldDef) return "enter text…";
    if (fieldDef.type === "number") return "enter number…";
    if (fieldDef.type === "date") return "YYYY-MM-DD";
    if (fieldDef.type === "select") return "select…";
    return "enter text…";
  }, [fieldDef]);

  const setField = (key: string) => {
    const nextField = fields.find((f) => f.key === key);
    const op = nextField
      ? defaultOperatorForType(nextField.type)
      : ("contains" as FilterOperator);
    onChange({
      ...condition,
      field: key,
      operator: op,
      value: "",
    });
  };

  const setOperator = (operator: FilterOperator) => {
    onChange({
      ...condition,
      operator,
      value:
        operator === "empty" || operator === "not_empty" ? "" : condition.value,
    });
  };

  return (
    <div
      className={cn(
        "inline-flex w-fit max-w-full items-stretch overflow-hidden rounded-full border border-gray-200 bg-white",
        className,
      )}
    >
      <Select value={condition.field} onValueChange={setField}>
        <SelectTrigger
          className={cn(
            bareControl,
            "w-auto max-w-[9.5rem] gap-1 rounded-none px-2 text-sm",
          )}
        >
          <Icon className="h-3.5 w-3.5 shrink-0 text-gray-500" />
          <SelectValue placeholder="Field" />
        </SelectTrigger>
        <SelectContent>
          {fields.map((f) => (
            <SelectItem key={f.key} value={f.key}>
              {f.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className={cn("flex shrink-0 items-stretch", segmentDivider)}>
        <OperatorSelect
          value={
            operators.includes(condition.operator)
              ? condition.operator
              : operators[0]
          }
          operators={operators}
          labels={fieldDef?.operatorLabels}
          onChange={setOperator}
          className="h-8 px-2"
        />
      </div>

      {needsValue ? (
        isSelectValue ? (
          <Select
            value={condition.value || undefined}
            onValueChange={(value) => onChange({ ...condition, value })}
          >
            <SelectTrigger
              className={cn(
                bareControl,
                segmentDivider,
                "w-[9.5rem] shrink-0 rounded-none px-2 text-sm",
              )}
            >
              <SelectValue placeholder={valuePlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {fieldDef!.options!.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : fieldDef?.type === "date" ? (
          <Input
            type="date"
            value={condition.value}
            onChange={(e) =>
              onChange({ ...condition, value: e.target.value })
            }
            className={cn(
              bareControl,
              segmentDivider,
              "w-[9.5rem] shrink-0 rounded-none px-2 text-sm",
            )}
          />
        ) : (
          <Input
            type={fieldDef?.type === "number" ? "number" : "text"}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (draft !== condition.value) {
                onChange({ ...condition, value: draft });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onChange({ ...condition, value: draft });
              }
            }}
            placeholder={valuePlaceholder}
            className={cn(
              bareControl,
              segmentDivider,
              "w-[9.5rem] shrink-0 rounded-none px-2 text-sm",
            )}
          />
        )
      ) : (
        <div
          className={cn(
            segmentDivider,
            "flex h-8 w-[7rem] shrink-0 items-center px-2 text-sm text-gray-400",
          )}
        >
          —
        </div>
      )}

      <button
        type="button"
        onClick={onRemove}
        className={cn(
          segmentDivider,
          "inline-flex h-8 w-8 shrink-0 items-center justify-center text-gray-400 outline-none hover:bg-gray-50 hover:text-gray-700",
        )}
        aria-label="Remove filter"
        title="Remove filter"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
