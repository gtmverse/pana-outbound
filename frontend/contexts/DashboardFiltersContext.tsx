// @ts-nocheck
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import {
  resolveDashboardRange,
  startOfDayFromYmd,
  toYmd,
} from "@/lib/dashboardDateRange";

export type DashboardDatePreset =
  | "all"
  | "last7"
  | "last30"
  | "quarter"
  | "year"
  | "custom";

type DashboardFiltersContextValue = {
  datePreset: DashboardDatePreset;
  setDatePreset: (p: DashboardDatePreset) => void;
  customRangeStart: string;
  customRangeEnd: string;
  setCustomRange: (start: string, end: string) => void;
  /** Workspace event id or `"all"` */
  eventId: string;
  setEventId: (id: string) => void;
  rangeStartStr: string;
  rangeEndStr: string;
  /**
   * Derived from `rangeStartStr` so stale dev bundles that still read
   * `filterMonth.year` / `filterMonth.month` do not crash.
   */
  filterMonth: { year: number; month: number };
  setFilterMonth: (m: { year: number; month: number }) => void;
  /** @deprecated Always `"all"`; kept for stale bundle compat */
  eventTypeId: string;
  setEventTypeId: (id: string) => void;
};

const DashboardFiltersContext =
  createContext<DashboardFiltersContextValue | null>(null);

export function DashboardFiltersProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [datePreset, setDatePreset] =
    useState<DashboardDatePreset>("last30");
  const [customRangeStart, setCustomRangeStart] = useState("");
  const [customRangeEnd, setCustomRangeEnd] = useState("");
  const [eventId, setEventId] = useState<string>("all");

  const setCustomRange = useCallback((start: string, end: string) => {
    setCustomRangeStart(start);
    setCustomRangeEnd(end);
  }, []);

  const { rangeStartStr, rangeEndStr } = useMemo(
    () => resolveDashboardRange(datePreset, customRangeStart, customRangeEnd),
    [datePreset, customRangeStart, customRangeEnd],
  );

  const filterMonth = useMemo(() => {
    const d = startOfDayFromYmd(rangeStartStr);
    return { year: d.getFullYear(), month: d.getMonth() };
  }, [rangeStartStr]);

  const setFilterMonth = useCallback(
    (m: { year: number; month: number }) => {
      const y = m.year;
      const mi = m.month;
      const start = new Date(y, mi, 1);
      const end = new Date(y, mi + 1, 0);
      setCustomRange(toYmd(start), toYmd(end));
      setDatePreset("custom");
    },
    [setCustomRange, setDatePreset],
  );

  const setEventTypeId = useCallback(() => {
    /* no-op: event type filter removed; stale chunks may still call this */
  }, []);

  const value = useMemo(
    () => ({
      datePreset,
      setDatePreset,
      customRangeStart,
      customRangeEnd,
      setCustomRange,
      eventId,
      setEventId,
      rangeStartStr,
      rangeEndStr,
      filterMonth,
      setFilterMonth,
      eventTypeId: "all",
      setEventTypeId,
    }),
    [
      datePreset,
      customRangeStart,
      customRangeEnd,
      setCustomRange,
      eventId,
      rangeStartStr,
      rangeEndStr,
      filterMonth,
      setFilterMonth,
      setEventTypeId,
    ],
  );

  return (
    <DashboardFiltersContext.Provider value={value}>
      {children}
    </DashboardFiltersContext.Provider>
  );
}

export function useOptionalDashboardFilters() {
  return useContext(DashboardFiltersContext);
}

export function useDashboardFilters() {
  const ctx = useOptionalDashboardFilters();
  if (!ctx) {
    throw new Error(
      "useDashboardFilters must be used within DashboardFiltersProvider",
    );
  }
  return ctx;
}
