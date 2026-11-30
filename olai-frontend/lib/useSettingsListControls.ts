import { useCallback, useEffect, useMemo, useState } from "react";

export type UseSettingsListControlsOptions<T> = {
  pageSize?: number;
  searchAccessor?: (item: T) => string;
  filterFn?: (item: T) => boolean;
};

export function useSettingsListControls<T>(
  items: T[],
  options: UseSettingsListControlsOptions<T> = {},
) {
  const { pageSize: initialPageSize = 10, searchAccessor, filterFn } = options;
  const [pageSize, setPageSizeState] = useState(initialPageSize);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch]);

  const filteredItems = useMemo(() => {
    let result = items;
    if (filterFn) {
      result = result.filter(filterFn);
    }
    const query = debouncedSearch.trim().toLowerCase();
    if (!query || !searchAccessor) {
      return result;
    }
    return result.filter((item) =>
      searchAccessor(item).toLowerCase().includes(query),
    );
  }, [items, debouncedSearch, filterFn, searchAccessor]);

  const setPageSize = useCallback((nextPageSize: number) => {
    setPageSizeState(nextPageSize);
    setCurrentPage(1);
  }, []);

  const totalCount = filteredItems.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const rangeStart = totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, totalCount);

  return {
    search,
    setSearch,
    debouncedSearch,
    currentPage: safePage,
    setCurrentPage,
    paginatedItems,
    totalCount,
    totalPages,
    rangeStart,
    rangeEnd,
    pageSize,
    setPageSize,
    hasPagination: totalCount > pageSize,
    isSearching: debouncedSearch.trim().length > 0,
  };
}
