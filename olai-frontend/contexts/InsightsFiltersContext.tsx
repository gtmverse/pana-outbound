// @ts-nocheck
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { resolveDashboardRange } from "@/lib/dashboardDateRange";

/**
 * InsightsFiltersContext
 * ---------------------
 * Dedicated filters state for the workspace Insights page. Kept intentionally
 * separate from DashboardFiltersContext so flipping an event filter on the
 * dashboard doesn't silently change the Insights view and vice versa.
 *
 * Filters exposed:
 *   - datePreset + custom range → resolved to rangeStartStr / rangeEndStr
 *   - eventId   ("all" or UUID)
 *   - teamId    ("all" or UUID)
 *   - memberId  ("all" or UUID — user id of the person who captured)
 */

export type InsightsDatePreset =
  | "last7"
  | "last30"
  | "quarter"
  | "year"
  | "custom";

type InsightsFiltersContextValue = {
  datePreset: InsightsDatePreset;
  setDatePreset: (p: InsightsDatePreset) => void;
  customRangeStart: string;
  customRangeEnd: string;
  setCustomRange: (start: string, end: string) => void;
  rangeStartStr: string;
  rangeEndStr: string;

  eventId: string;
  setEventId: (id: string) => void;
  teamId: string;
  setTeamId: (id: string) => void;
  memberId: string;
  setMemberId: (id: string) => void;

  resetFilters: () => void;
};

const InsightsFiltersContext =
  createContext<InsightsFiltersContextValue | null>(null);

export function InsightsFiltersProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [datePreset, setDatePreset] =
    useState<InsightsDatePreset>("last30");
  const [customRangeStart, setCustomRangeStart] = useState("");
  const [customRangeEnd, setCustomRangeEnd] = useState("");
  const [eventId, setEventId] = useState<string>("all");
  const [teamId, setTeamId] = useState<string>("all");
  const [memberId, setMemberId] = useState<string>("all");

  const setCustomRange = useCallback((start: string, end: string) => {
    setCustomRangeStart(start);
    setCustomRangeEnd(end);
  }, []);

  const { rangeStartStr, rangeEndStr } = useMemo(
    () => resolveDashboardRange(datePreset, customRangeStart, customRangeEnd),
    [datePreset, customRangeStart, customRangeEnd],
  );

  const resetFilters = useCallback(() => {
    setDatePreset("last30");
    setCustomRangeStart("");
    setCustomRangeEnd("");
    setEventId("all");
    setTeamId("all");
    setMemberId("all");
  }, []);

  const value = useMemo<InsightsFiltersContextValue>(
    () => ({
      datePreset,
      setDatePreset,
      customRangeStart,
      customRangeEnd,
      setCustomRange,
      rangeStartStr,
      rangeEndStr,
      eventId,
      setEventId,
      teamId,
      setTeamId,
      memberId,
      setMemberId,
      resetFilters,
    }),
    [
      datePreset,
      customRangeStart,
      customRangeEnd,
      setCustomRange,
      rangeStartStr,
      rangeEndStr,
      eventId,
      teamId,
      memberId,
      resetFilters,
    ],
  );

  return (
    <InsightsFiltersContext.Provider value={value}>
      {children}
    </InsightsFiltersContext.Provider>
  );
}

export function useOptionalInsightsFilters() {
  return useContext(InsightsFiltersContext);
}

export function useInsightsFilters() {
  const ctx = useOptionalInsightsFilters();
  if (!ctx) {
    throw new Error(
      "useInsightsFilters must be used within InsightsFiltersProvider",
    );
  }
  return ctx;
}
