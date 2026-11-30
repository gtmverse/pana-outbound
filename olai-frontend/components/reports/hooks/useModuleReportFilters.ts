// @ts-nocheck
import { useCallback, useMemo } from "react";
import { useRouter } from "next/router";
import {
  getPresetRange,
  resolveDashboardRange,
} from "@/lib/dashboardDateRange";
import type { ModuleReportDatePreset } from "@/components/reports/lib/module-report-types";

const PRESET_VALUES: ModuleReportDatePreset[] = [
  "last7",
  "last30",
  "quarter",
  "year",
  "custom",
];

function parsePreset(raw: unknown): ModuleReportDatePreset {
  if (typeof raw === "string" && PRESET_VALUES.includes(raw as ModuleReportDatePreset)) {
    return raw as ModuleReportDatePreset;
  }
  return "last30";
}

function readStringQuery(
  query: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const raw = query[key];
  return typeof raw === "string" ? raw : undefined;
}

export type UseModuleReportFiltersOptions = {
  /** Extra query keys synced to URL (e.g. status, source). */
  filterKeys?: string[];
  defaultPreset?: ModuleReportDatePreset;
};

/**
 * URL-synced date range + optional module filters for report pages.
 */
export function useModuleReportFilters(options: UseModuleReportFiltersOptions = {}) {
  const { filterKeys = [], defaultPreset = "last30" } = options;
  const router = useRouter();
  const { asPath, query } = router;

  const datePreset = parsePreset(readStringQuery(query, "date_preset") ?? defaultPreset);
  const customStart = readStringQuery(query, "start") ?? "";
  const customEnd = readStringQuery(query, "end") ?? "";

  const { rangeStartStr, rangeEndStr } = useMemo(() => {
    if (datePreset === "custom" && customStart && customEnd) {
      return resolveDashboardRange("custom", customStart, customEnd);
    }
    if (datePreset !== "custom") {
      const { startStr, endStr } = getPresetRange(datePreset);
      return { rangeStartStr: startStr, rangeEndStr: endStr };
    }
    const fallback = getPresetRange(defaultPreset);
    return { rangeStartStr: fallback.startStr, rangeEndStr: fallback.endStr };
  }, [datePreset, customStart, customEnd, defaultPreset]);

  const moduleFilters = useMemo(() => {
    const out: Record<string, string> = {};
    for (const key of filterKeys) {
      out[key] = readStringQuery(query, key) ?? "all";
    }
    return out;
  }, [asPath, filterKeys, query]);

  const pushQuery = useCallback(
    (patch: Record<string, string | undefined>) => {
      if (!router.isReady) return;

      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(router.query)) {
        if (typeof v === "string") next[k] = v;
      }
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === "" || v === "all") {
          delete next[k];
        } else {
          next[k] = v;
        }
      }
      if (router.asPath.includes("segment=reports") || router.query.segment === "reports") {
        next.segment = "reports";
      }
      if (typeof window !== "undefined") {
        if (new URLSearchParams(window.location.search).get("segment") === "reports") {
          next.segment = "reports";
        }
      }
      void router.replace({ pathname: router.pathname, query: next }, undefined, {
        shallow: true,
      });
    },
    [router],
  );

  const setDatePreset = useCallback(
    (preset: ModuleReportDatePreset) => {
      if (preset === "custom") {
        pushQuery({ date_preset: "custom" });
        return;
      }
      const { startStr, endStr } = getPresetRange(preset);
      pushQuery({
        date_preset: preset,
        start: startStr,
        end: endStr,
      });
    },
    [pushQuery],
  );

  const setCustomRange = useCallback(
    (start: string, end: string) => {
      pushQuery({
        date_preset: "custom",
        start,
        end,
      });
    },
    [pushQuery],
  );

  const setModuleFilter = useCallback(
    (key: string, value: string) => {
      pushQuery({ [key]: value === "all" ? undefined : value });
    },
    [pushQuery],
  );

  const applyFilterSnapshot = useCallback(
    (filters: Record<string, string>) => {
      const patch: Record<string, string | undefined> = {};
      if (filters.date_preset) patch.date_preset = filters.date_preset;
      if (filters.start) patch.start = filters.start;
      if (filters.end) patch.end = filters.end;
      for (const key of filterKeys) {
        patch[key] = filters[key];
      }
      pushQuery(patch);
    },
    [filterKeys, pushQuery],
  );

  const filterSnapshot = useMemo(
    () => ({
      date_preset: datePreset,
      start: rangeStartStr,
      end: rangeEndStr,
      ...moduleFilters,
    }),
    [datePreset, rangeStartStr, rangeEndStr, moduleFilters],
  );

  return {
    datePreset,
    rangeStartStr,
    rangeEndStr,
    customStart,
    customEnd,
    moduleFilters,
    filterSnapshot,
    setDatePreset,
    setCustomRange,
    setModuleFilter,
    applyFilterSnapshot,
  };
}
