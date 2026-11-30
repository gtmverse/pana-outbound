import { workspacePath } from "@/lib/workspacePath";

export type BudgetsReportFilters = {
  start: string;
  end: string;
  date_preset?: string;
  event?: string;
  health?: string;
};

/** Map report filters → budgets list URL query for drill-down. */
export function budgetsListQueryFromReportFilters(
  filters: BudgetsReportFilters,
  extra?: Record<string, string>,
): Record<string, string> {
  const query: Record<string, string> = {
    page: "1",
  };

  const mapAll = (key: string, value?: string) => {
    if (value && value !== "all") query[key] = value;
  };

  mapAll("event", filters.event);
  mapAll("health", filters.health);

  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v && v !== "all") query[k] = v;
    }
  }

  return query;
}

export function budgetsListHref(
  workspaceId: string,
  filters: BudgetsReportFilters,
  extra?: Record<string, string>,
): string {
  const query = budgetsListQueryFromReportFilters(filters, extra);
  const params = new URLSearchParams(query);
  const qs = params.toString();
  return `${workspacePath(workspaceId, "/expenses/budgets")}${qs ? `?${qs}` : ""}`;
}

export function breakdownKeyToListFilter(
  breakdown: "health" | "event",
  key: string,
): Record<string, string> {
  if (!key || key === "unknown") return {};
  if (breakdown === "health") {
    if (key === "no_budget") return {};
    return { health: key };
  }
  if (breakdown === "event") {
    return { event: key };
  }
  return {};
}
