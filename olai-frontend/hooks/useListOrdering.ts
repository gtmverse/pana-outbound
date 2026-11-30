import { useCallback, useMemo } from "react";
import {
  parseOrdering,
  toggleOrdering,
  type ToggleOrderingOptions,
} from "@/lib/list-ordering";

export function useListOrdering(
  ordering: string,
  onOrderingChange: (ordering: string) => void,
  options: ToggleOrderingOptions = {},
) {
  const { sortField, sortDirection } = useMemo(
    () => parseOrdering(ordering, options.defaultOrdering),
    [ordering, options.defaultOrdering],
  );

  const handleSortClick = useCallback(
    (field: string) => {
      onOrderingChange(toggleOrdering(ordering, field, options));
    },
    [ordering, onOrderingChange, options],
  );

  return {
    ordering,
    sortField,
    sortDirection,
    handleSortClick,
  };
}
