import { workspacePath } from "@/lib/workspacePath";

export type DemoBookingsReportFilters = {
  start: string;
  end: string;
  date_preset?: string;
  workspace_event_id?: string;
  status?: string;
  source?: string;
  mode?: string;
  sales_rep?: string;
};

/** Map report filters → demo bookings list URL query for drill-down. */
export function demoBookingsListQueryFromReportFilters(
  filters: DemoBookingsReportFilters,
  extra?: Record<string, string>,
): Record<string, string> {
  const query: Record<string, string> = {
    page: "1",
  };

  if (filters.start) query.start_date_from = filters.start;
  if (filters.end) query.start_date_to = filters.end;

  const mapAll = (key: string, value?: string) => {
    if (value && value !== "all") query[key] = value;
  };

  mapAll("workspace_event_id", filters.workspace_event_id);
  mapAll("status", filters.status);
  mapAll("source", filters.source);
  mapAll("mode", filters.mode);
  mapAll("sales_rep", filters.sales_rep);

  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v && v !== "all") query[k] = v;
    }
  }

  return query;
}

export function demoBookingsListHref(
  workspaceId: string,
  filters: DemoBookingsReportFilters,
  extra?: Record<string, string>,
): string {
  const query = demoBookingsListQueryFromReportFilters(filters, extra);
  const params = new URLSearchParams(query);
  const qs = params.toString();
  return `${workspacePath(workspaceId, "/demo-bookings")}${qs ? `?${qs}` : ""}`;
}

/** Status/source keys from breakdown charts → list filter values. */
export function breakdownKeyToListFilter(
  breakdown: "status" | "source" | "mode",
  key: string,
): Record<string, string> {
  if (!key || key === "unknown") return {};
  if (breakdown === "status") {
    return { status: key.toLowerCase().replace(/\s+/g, "-") };
  }
  if (breakdown === "source") {
    return { source: key.toLowerCase().replace(/\s+/g, "_") };
  }
  if (breakdown === "mode") {
    return { mode: key };
  }
  return {};
}
