import { workspacePath } from "@/lib/workspacePath";

export type EventsReportFilters = {
  start: string;
  end: string;
  date_preset?: string;
  segment?: string;
  objective?: string;
  event_type?: string;
  team_id?: string;
};

/** Map report filters → events list URL query for drill-down. */
export function eventsListQueryFromReportFilters(
  filters: EventsReportFilters,
  extra?: Record<string, string>,
): Record<string, string> {
  const query: Record<string, string> = {};

  const mapAll = (key: string, value?: string) => {
    if (value && value !== "all") query[key] = value;
  };

  mapAll("segment", filters.segment);
  mapAll("objective", filters.objective);
  mapAll("event_type", filters.event_type);
  mapAll("team_id", filters.team_id);

  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v && v !== "all") query[k] = v;
    }
  }

  return query;
}

export function eventsListHref(
  workspaceId: string,
  filters: EventsReportFilters,
  extra?: Record<string, string>,
): string {
  const query = eventsListQueryFromReportFilters(filters, extra);
  const params = new URLSearchParams(query);
  const qs = params.toString();
  return `${workspacePath(workspaceId, "/events")}${qs ? `?${qs}` : ""}`;
}

export function breakdownKeyToListFilter(
  breakdown: "status" | "segment" | "objective" | "event_type",
  key: string,
): Record<string, string> {
  if (!key || key === "unknown") return {};
  if (breakdown === "status" || breakdown === "segment") {
    if (key === "active" || key === "completed") {
      return { segment: key };
    }
    return {};
  }
  if (breakdown === "objective") {
    if (key === "unset") return {};
    return { objective: key };
  }
  if (breakdown === "event_type") {
    if (key === "unset") return {};
    return { event_type: key };
  }
  return {};
}
