import useSWR from "swr";
import { listEvents } from "@/lib/eventsService";

export function dashboardActiveEventsKey(workspaceId: string | undefined) {
  return workspaceId ? `dashboard-active-events-${workspaceId}` : null;
}

export function dashboardFilterEventsKey(workspaceId: string | undefined) {
  return workspaceId ? `dashboard-filter-events-${workspaceId}` : null;
}

/** Active events only — upcoming widgets and top performers. */
export function useDashboardActiveEvents(workspaceId: string | undefined) {
  return useSWR(
    dashboardActiveEventsKey(workspaceId),
    () => listEvents(workspaceId!, { segment: "active", page_size: 500 }),
    { revalidateOnFocus: false, dedupingInterval: 30_000 },
  );
}

/** Active + completed events for the dashboard event filter dropdown. */
export function useDashboardFilterEvents(workspaceId: string | undefined) {
  return useSWR(
    dashboardFilterEventsKey(workspaceId),
    () => listEvents(workspaceId!, { segment: "all", page_size: 500 }),
    { revalidateOnFocus: false, dedupingInterval: 30_000 },
  );
}

export function normalizeEventsList(payload: unknown): any[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object" && "results" in payload) {
    return (payload as { results?: unknown[] }).results || [];
  }
  return [];
}
