import { workspacePath } from "@/lib/workspacePath";

export type ExpensesReportFilters = {
  start: string;
  end: string;
  date_preset?: string;
  status?: string;
  category?: string;
  event?: string;
};

/** Map report filters → expenses list URL query for drill-down. */
export function expensesListQueryFromReportFilters(
  filters: ExpensesReportFilters,
  extra?: Record<string, string>,
): Record<string, string> {
  const query: Record<string, string> = {
    page: "1",
  };

  if (filters.start) query.spent_after = filters.start;
  if (filters.end) query.spent_before = filters.end;

  const mapAll = (key: string, value?: string) => {
    if (value && value !== "all") query[key] = value;
  };

  mapAll("status", filters.status);
  mapAll("category", filters.category);
  mapAll("event", filters.event);

  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v && v !== "all") query[k] = v;
    }
  }

  return query;
}

export function expensesListHref(
  workspaceId: string,
  filters: ExpensesReportFilters,
  extra?: Record<string, string>,
): string {
  const query = expensesListQueryFromReportFilters(filters, extra);
  const params = new URLSearchParams(query);
  const qs = params.toString();
  return `${workspacePath(workspaceId, "/expenses")}${qs ? `?${qs}` : ""}`;
}

/** Keys from breakdown charts → list filter values. */
export function breakdownKeyToListFilter(
  breakdown: "status" | "category" | "event",
  key: string,
): Record<string, string> {
  if (!key || key === "unknown") return {};
  if (breakdown === "status") {
    return { status: key.toLowerCase() };
  }
  if (breakdown === "category") {
    if (key === "uncategorized") return {};
    return { category: key };
  }
  if (breakdown === "event") {
    return { event: key === "none" ? "none" : key };
  }
  return {};
}
