"use client";

import { useCallback, useMemo } from "react";
import {
  conditionsToQueryParams,
  defaultOperatorForType,
  parseConditionsFromQuery,
  type FilterCondition,
  type FilterFieldDef,
} from "@/lib/filters";

type PushQuery = (patch: Record<string, unknown>) => void;

export function useUrlConditionFilters({
  query,
  isReady,
  pushQuery,
  fields,
}: {
  query: Record<string, unknown>;
  isReady: boolean;
  pushQuery: PushQuery;
  fields: FilterFieldDef[];
}) {
  const conditions = useMemo(
    () => parseConditionsFromQuery(isReady ? query : {}),
    [isReady, query],
  );

  const handleChange = useCallback(
    (next: FilterCondition[]) => {
      const { flt } = conditionsToQueryParams(next);
      pushQuery({ flt, page: 1 });
    },
    [pushQuery],
  );

  const handleAdd = useCallback(() => {
    const field = fields[0];
    const next: FilterCondition = {
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      field: field?.key || "name",
      operator: field ? defaultOperatorForType(field.type) : "contains",
      value: "",
    };
    handleChange([...conditions, next]);
  }, [conditions, fields, handleChange]);

  const activeCount = useMemo(
    () =>
      conditions.filter((c) => {
        if (c.operator === "empty" || c.operator === "not_empty") return true;
        return Boolean(String(c.value || "").trim());
      }).length,
    [conditions],
  );

  return {
    conditions,
    handleChange,
    handleAdd,
    activeCount,
  };
}
