import { workspacePath } from "@/lib/workspacePath";
import {
  breakdownKeyToListFilter,
  leadsListHref,
  type LeadsReportFilters,
} from "@/components/reports/lib/leads-report-query";

export type DashboardDrillFilters = {
  start: string;
  end: string;
  eventId?: string;
  datePreset?: string;
};

function reportDateQuery(filters: DashboardDrillFilters): URLSearchParams {
  const params = new URLSearchParams();
  params.set("segment", "reports");
  if (filters.datePreset && filters.datePreset !== "custom") {
    params.set("date_preset", filters.datePreset);
  } else {
    params.set("date_preset", "custom");
  }
  if (filters.start) params.set("start", filters.start);
  if (filters.end) params.set("end", filters.end);
  return params;
}

export function dashboardLeadsListHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
  extra?: Record<string, string>,
): string {
  const reportFilters: LeadsReportFilters = {
    start: filters.start,
    end: filters.end,
    event_id: filters.eventId,
  };
  return leadsListHref(workspaceId, reportFilters, extra);
}

export function dashboardLeadsReportHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
): string {
  const params = reportDateQuery(filters);
  if (filters.eventId && filters.eventId !== "all") {
    params.set("event_id", filters.eventId);
  }
  return `${workspacePath(workspaceId, "/leads")}?${params.toString()}`;
}

export function dashboardDemosListHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
  extra?: Record<string, string>,
): string {
  const params = new URLSearchParams({ page: "1" });
  if (filters.start) params.set("start_date_from", filters.start);
  if (filters.end) params.set("start_date_to", filters.end);
  if (filters.eventId && filters.eventId !== "all") {
    params.set("workspace_event_id", filters.eventId);
  }
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (value && value !== "all") params.set(key, value);
    }
  }
  const qs = params.toString();
  return `${workspacePath(workspaceId, "/demo-bookings")}${qs ? `?${qs}` : ""}`;
}

export function dashboardDemosReportHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
): string {
  const params = reportDateQuery(filters);
  if (filters.eventId && filters.eventId !== "all") {
    params.set("workspace_event_id", filters.eventId);
  }
  return `${workspacePath(workspaceId, "/demo-bookings")}?${params.toString()}`;
}

export function dashboardExpensesReportHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
): string {
  const params = reportDateQuery(filters);
  if (filters.eventId && filters.eventId !== "all") {
    params.set("event", filters.eventId);
  }
  return `${workspacePath(workspaceId, "/expenses")}?${params.toString()}`;
}

export function dashboardBudgetsReportHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
): string {
  const params = reportDateQuery(filters);
  if (filters.eventId && filters.eventId !== "all") {
    params.set("event", filters.eventId);
  }
  return `${workspacePath(workspaceId, "/expenses/budgets")}?${params.toString()}`;
}

export function dashboardInsightsHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
): string {
  const params = new URLSearchParams();
  if (filters.start) params.set("start", filters.start);
  if (filters.end) params.set("end", filters.end);
  if (filters.eventId && filters.eventId !== "all") {
    params.set("event_id", filters.eventId);
  }
  const qs = params.toString();
  return `${workspacePath(workspaceId, "/insights")}${qs ? `?${qs}` : ""}`;
}

export function dashboardLeadBreakdownHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
  breakdown: "status" | "source",
  key: string,
): string {
  const extra = breakdownKeyToListFilter(breakdown, key);
  return dashboardLeadsListHref(workspaceId, filters, extra);
}

/** Drill to leads captured on a single chart day (inclusive). */
export function dashboardLeadsOnDayHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
  dayYmd: string,
): string {
  return dashboardLeadsListHref(workspaceId, filters, {
    created_from: dayYmd,
    created_to: dayYmd,
  });
}

/** Drill to demos scheduled on a single chart day (inclusive). */
export function dashboardDemosOnDayHref(
  workspaceId: string,
  filters: DashboardDrillFilters,
  dayYmd: string,
): string {
  return dashboardDemosListHref(workspaceId, filters, {
    start_date_from: dayYmd,
    start_date_to: dayYmd,
  });
}
