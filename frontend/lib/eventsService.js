//event-management/frontend/lib/eventService.js
import apiClient from "./apiClient";

/**
 * Events API helper that matches the backend CRUD spec.
 *
 * Base routes (relative to /api):
 * - POST   /v1/{workspace_id}/events/
 * - GET    /v1/{workspace_id}/events/?segment=all|active|completed
 * - GET    /v1/{workspace_id}/events/{event_id}/
 * - PATCH  /v1/{workspace_id}/events/{event_id}/
 * - DELETE /v1/{workspace_id}/events/{event_id}/
 * - POST   /v1/{workspace_id}/events/{event_id}/complete/
 * - POST   /v1/{workspace_id}/events/{event_id}/reopen/
 */

export async function createEvent(workspaceId, payload) {
  return apiClient.fetch(`/v1/${workspaceId}/events/`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function listEvents(workspaceId, query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      params.append(key, value);
    }
  });
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiClient.fetch(`/v1/${workspaceId}/events/${qs}`);
}

export async function getEvent(workspaceId, eventId) {
  return apiClient.fetch(`/v1/${workspaceId}/events/${eventId}/`);
}

export async function updateEvent(
  workspaceId,
  eventId,
  payload,
  { replace } = {}
) {
  const method = replace ? "PUT" : "PATCH";
  return apiClient.fetch(`/v1/${workspaceId}/events/${eventId}/`, {
    method,
    body: JSON.stringify(payload),
  });
}

export async function deleteEvent(
  workspaceId,
  eventId,
  { permanent = false } = {}
) {
  const qs = permanent ? "?permanent=true" : "";
  return apiClient.fetch(`/v1/${workspaceId}/events/${eventId}/${qs}`, {
    method: "DELETE",
  });
}

/** Mark an active event as completed. */
export async function completeEvent(workspaceId, eventId) {
  return apiClient.fetch(`/v1/${workspaceId}/events/${eventId}/complete/`, {
    method: "POST",
  });
}

/** Move a completed event back to active. */
export async function reopenEvent(workspaceId, eventId) {
  return apiClient.fetch(`/v1/${workspaceId}/events/${eventId}/reopen/`, {
    method: "POST",
  });
}

/** Top performers (leads added / people scanned) for an event. */
export async function getEventTopPerformers(
  workspaceId,
  eventId,
  { metric = "leads", limit = 10 } = {},
) {
  const params = new URLSearchParams();
  if (metric) params.set("metric", metric);
  if (limit) params.set("limit", String(limit));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiClient.fetch(
    `/v1/${workspaceId}/events/${eventId}/top-performers/${qs}`,
  );
}

/** AI-suggested / discovered external events (Perplexity-backed on server). */
export async function listAiSuggestedEvents(workspaceId, query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    if (key === "watchlist" && !value) return;
    params.append(key, value);
  });
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiClient.fetch(`/v1/${workspaceId}/events/ai-suggested/${qs}`);
}

export async function getDiscoveredEvent(workspaceId, discoveredId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovered/${discoveredId}/`,
  );
}

/** Read-only mapped fields for the create-event form (no conversion side effects). */
export async function getPrefillData(workspaceId, discoveredId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovered/${discoveredId}/prefill/`,
  );
}

/** Search curated global event directory for autocomplete. */
export async function suggestDirectoryEvents(workspaceId, query, { limit = 10 } = {}) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (limit) params.set("limit", String(limit));
  return apiClient.fetch(
    `/v1/${workspaceId}/events/directory/suggest/?${params.toString()}`,
  );
}

/** ICP-ranked curated directory events for Discover. */
export async function recommendDirectoryEvents(
  workspaceId,
  { limit = 2000, q, icpProfile } = {},
) {
  const params = new URLSearchParams();
  if (limit) params.set("limit", String(limit));
  if (q) params.set("q", q);
  if (icpProfile) params.set("icp_profile", icpProfile);
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiClient.fetch(
    `/v1/${workspaceId}/events/directory/recommend/${qs}`,
  );
}

/** Prefill create form from a curated directory entry. */
export async function getDirectoryPrefillData(workspaceId, entryId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/directory/${entryId}/prefill/`,
  );
}

/**
 * @param {Object} opts
 * @param {boolean} [opts.sync] — wait for completion (30–90s)
 * @param {boolean} [opts.deep] — OpenAI web search with a larger search context
 */
export async function refreshDiscoveredEvents(
  workspaceId,
  { sync = false, deep = false, force = false } = {},
) {
  const params = new URLSearchParams();
  if (sync) params.set("sync", "true");
  if (deep) params.set("deep", "true");
  if (force) params.set("force", "true");
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovered/refresh/${qs}`,
    { method: "POST" },
  );
}

/** Sync refresh — waits for OpenAI web search + upsert. */
export async function refreshDiscoveredEventsSync(workspaceId, { deep = false } = {}) {
  return refreshDiscoveredEvents(workspaceId, { sync: true, deep });
}

/**
 * AI web search for a prompt. Catalog vector search is a separate fast call.
 * @param {Object} opts
 * @param {string} opts.prompt — user search query
 * @param {boolean} [opts.deep] — larger OpenAI web-search context
 * @param {Object} [opts.query] — optional list filters (sort, budget_max, etc.)
 */
export async function searchDiscoveredEvents(
  workspaceId,
  {
    prompt,
    deep = false,
    includeDirectory = true,
    curatedCount = 0,
    force = false,
    icpProfile,
    query = {},
  } = {},
) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    params.append(key, value);
  });
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovered/search/${qs}`,
    {
      method: "POST",
      body: JSON.stringify({
        prompt,
        deep,
        include_directory: includeDirectory,
        curated_count: curatedCount,
        force,
        ...(icpProfile ? { icp_profile: icpProfile } : {}),
      }),
    },
  );
}

export async function getDiscoveryJob(workspaceId, jobId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovery-jobs/${jobId}/`,
  );
}

export async function saveDiscoveredEvent(workspaceId, discoveredId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovered/${discoveredId}/save/`,
    { method: "POST" },
  );
}

export async function unsaveDiscoveredEvent(workspaceId, discoveredId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovered/${discoveredId}/save/`,
    { method: "DELETE" },
  );
}

export async function saveDirectoryEntry(workspaceId, entryId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/directory/${entryId}/save/`,
    { method: "POST" },
  );
}

export async function unsaveDirectoryEntry(workspaceId, entryId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/directory/${entryId}/save/`,
    { method: "DELETE" },
  );
}

export async function reviewDiscoveredEvent(workspaceId, discoveredId, action) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovered/${discoveredId}/review/`,
    {
      method: "POST",
      body: JSON.stringify({ action }),
    },
  );
}

export async function submitDiscoveredToDirectory(workspaceId, ids) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/discovered/submit-directory/`,
    {
      method: "POST",
      body: JSON.stringify({ ids }),
    },
  );
}

export async function createEventFromDiscovered(workspaceId, discoveredId, body = {}) {
  return apiClient.fetch(
    `/v1/${workspaceId}/events/from-discovered/${discoveredId}/`,
    { method: "POST", body: JSON.stringify(body) },
  );
}

export async function getWorkspaceIcpConfig(workspaceId) {
  return apiClient.fetch(`/v1/workspaces/${workspaceId}/icp-config/`);
}

export async function patchWorkspaceIcpConfig(workspaceId, payload) {
  return apiClient.fetch(`/v1/workspaces/${workspaceId}/icp-config/`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
