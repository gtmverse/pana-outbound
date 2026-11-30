import { listEvents } from "./eventsService";

/**
 * Next upcoming events by start_date (today onward), sorted ascending.
 */
export async function fetchUpcomingEvents(workspaceId, limit = 8) {
  const payload = await listEvents(workspaceId, { segment: "active" });
  const raw = Array.isArray(payload) ? payload : payload?.results || [];
  const todayStr = new Date().toISOString().slice(0, 10);
  return raw
    .filter(
      (e) =>
        (e.status || "active") === "active" &&
        e.start_date &&
        String(e.start_date) >= todayStr,
    )
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))
    .slice(0, limit);
}
