import { normalizeEventUrl } from "./eventSourceDedupe";

export const POLL_FAILURE_LIMIT = 3;

/** Same cutoff as the backend stale-job timeout. */
export const DISCOVERY_POLL_MAX_MS = 10 * 60 * 1000;
export const DISCOVERY_POLL_FAST_MS = 4000;
export const DISCOVERY_POLL_SLOW_MS = 8000;
export const DISCOVERY_POLL_SLOW_AFTER_MS = 60 * 1000;

/** How long to wait before the next job poll. Slows down after the first minute. */
export function discoveryPollDelay(elapsedMs = 0) {
  return elapsedMs >= DISCOVERY_POLL_SLOW_AFTER_MS
    ? DISCOVERY_POLL_SLOW_MS
    : DISCOVERY_POLL_FAST_MS;
}

/**
 * Keep polling a Discover AI job until it finishes, fails, or the 10 minute
 * budget runs out. A new search passes unmounted/stop so the old poll ends.
 */
export function discoveryPollDecision({
  unmounted = false,
  failures = 0,
  status = null,
  elapsedMs = 0,
  maxMs = DISCOVERY_POLL_MAX_MS,
  failureLimit = POLL_FAILURE_LIMIT,
} = {}) {
  if (unmounted) return "stop";
  if (status === "done" || status === "failed") return "finish";
  if (failures >= failureLimit) return "stop";
  if (elapsedMs >= maxMs) return "timeout";
  return "continue";
}

export function discoveryProgressMessage(elapsedMs = 0) {
  if (elapsedMs >= DISCOVERY_POLL_SLOW_AFTER_MS) {
    return "Still searching the web, results will appear here when ready";
  }
  return "Searching the web for more events...";
}

/** Error text for a finished failure. Empty while the job is still queued or running. */
export function discoveryFailureToast(job) {
  const status = job?.status || "";
  if (status === "queued" || status === "running" || !status) return "";
  if (status === "failed" && job?.error) return String(job.error);
  if (status === "failed") {
    return "The web search timed out. Curated results are still listed.";
  }
  return "";
}

/** Session saved while a job is still running. Results stay off until the job is done. */
export function runningSearchSession({
  prompt,
  directoryResults = [],
  jobId,
  searchedAt = Date.now(),
} = {}) {
  return {
    prompt,
    status: "running",
    directoryResults,
    searchedAt,
    jobId,
    agentExpected: false,
    agentStatus: "",
    agentResults: [],
  };
}

export function shouldResumeDiscoveryJob(entry) {
  return Boolean(entry?.jobId) && entry?.status === "running";
}

/** Decide whether a Discover job poll should stop, finish, or try again. */
export function pollDecision({
  unmounted = false,
  failures = 0,
  status = null,
  failureLimit = POLL_FAILURE_LIMIT,
} = {}) {
  if (unmounted) return "stop";
  if (status === "done" || status === "failed") return "finish";
  if (failures >= failureLimit) return "stop";
  return "continue";
}

export const AGENT_POLL_INTERVAL_MS = 10000;
export const AGENT_POLL_MAX_MS = 600000;

/** Decide whether to keep polling a job for agent results. */
export function agentPollDecision({
  unmounted = false,
  failures = 0,
  agentExpected = false,
  agentStatus = "",
  elapsedMs = 0,
  maxMs = AGENT_POLL_MAX_MS,
  failureLimit = POLL_FAILURE_LIMIT,
} = {}) {
  if (unmounted) return "stop";
  if (!agentExpected) return "finish";
  if (agentStatus && agentStatus !== "pending") return "finish";
  if (failures >= failureLimit) return "stop";
  if (elapsedMs >= maxMs) return "finish";
  return "continue";
}

function rowUrl(row) {
  return normalizeEventUrl(
    row?.event_url ||
      row?.source_url ||
      row?.payload?.event_url ||
      row?.payload?.source_url ||
      "",
  );
}

function rowName(row) {
  return String(row?.name || row?.event_name || "")
    .trim()
    .toLowerCase();
}

/** Append new agent rows, dropping ones already shown by id, URL, or name. */
export function mergeAgentResults(existingAgent, incomingAgent, directoryRows, aiRows) {
  const merged = Array.isArray(existingAgent) ? [...existingAgent] : [];
  const seenIds = new Set();
  const seenUrls = new Set();
  const seenNames = new Set();
  const remember = (row) => {
    const id = String(row?.id || "");
    const url = rowUrl(row);
    const name = rowName(row);
    if (id) seenIds.add(id);
    if (url) seenUrls.add(url);
    if (name) seenNames.add(name);
  };
  merged.forEach(remember);
  (directoryRows || []).forEach(remember);
  (aiRows || []).forEach(remember);
  let added = 0;
  for (const row of incomingAgent || []) {
    const id = String(row?.id || "");
    const url = rowUrl(row);
    const name = rowName(row);
    if ((id && seenIds.has(id)) || (url && seenUrls.has(url)) || (name && seenNames.has(name))) {
      continue;
    }
    merged.push(row);
    added += 1;
    if (id) seenIds.add(id);
    remember(row);
  }
  return { merged, added };
}
