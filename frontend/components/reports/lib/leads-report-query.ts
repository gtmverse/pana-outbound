import { workspacePath } from "@/lib/workspacePath";

export type LeadsReportFilters = {
  start: string;
  end: string;
  date_preset?: string;
  status?: string;
  source?: string;
  event_id?: string;
  team_id?: string;
};

/** Map report filters → leads list URL query for drill-down. */
export function leadsListQueryFromReportFilters(
  filters: LeadsReportFilters,
  extra?: Record<string, string>,
): Record<string, string> {
  const query: Record<string, string> = {
    page: "1",
  };

  if (filters.start) query.created_from = filters.start;
  if (filters.end) query.created_to = filters.end;

  const mapAll = (key: string, value?: string) => {
    if (value && value !== "all") query[key] = value;
  };

  mapAll("status", filters.status);
  mapAll("source", filters.source);
  mapAll("event_id", filters.event_id);
  mapAll("team_id", filters.team_id);

  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v && v !== "all") query[k] = v;
    }
  }

  return query;
}

export function leadsListHref(
  workspaceId: string,
  filters: LeadsReportFilters,
  extra?: Record<string, string>,
): string {
  const query = leadsListQueryFromReportFilters(filters, extra);
  const params = new URLSearchParams(query);
  const qs = params.toString();
  return `${workspacePath(workspaceId, "/leads")}${qs ? `?${qs}` : ""}`;
}

/** Status/source keys from breakdown charts → list filter values. */
export function breakdownKeyToListFilter(
  breakdown: "status" | "source",
  key: string,
): Record<string, string> {
  if (!key || key === "unknown") return {};
  if (breakdown === "status") {
    return { status: key.toLowerCase().replace(/\s+/g, "_") };
  }
  if (breakdown === "source") {
    return { source: key.toLowerCase().replace(/\s+/g, "_") };
  }
  return {};
}
