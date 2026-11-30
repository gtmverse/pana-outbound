const MAX_HISTORY = 10;
const STORAGE_PREFIX = "discover-search:";

export type DiscoverSearchEntry = {
  prompt: string;
  status?: string;
  results?: unknown[];
  /** Curated directory matches for the same prompt (directory wins on dedupe). */
  directoryResults?: unknown[];
  searchedAt: number;
  jobId?: string;
  agentExpected?: boolean;
  agentStatus?: string;
  agentResults?: unknown[];
};

export type DiscoverSearchCache = {
  active: DiscoverSearchEntry | null;
  history: DiscoverSearchEntry[];
};

function storageKey(workspaceId: string) {
  return `${STORAGE_PREFIX}${workspaceId || "global"}`;
}

function canUseStorage() {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

export function loadDiscoverSearchCache(
  workspaceId: string | null | undefined,
): DiscoverSearchCache | null {
  if (!canUseStorage()) return null;
  const id = workspaceId || "global";
  try {
    const key = storageKey(id);
    let raw = localStorage.getItem(key);

    // Migration fallback from sessionStorage if available
    if (!raw && typeof sessionStorage !== "undefined") {
      raw = sessionStorage.getItem(key);
      if (raw) {
        try {
          localStorage.setItem(key, raw);
        } catch {
          // Ignore quota errors
        }
      }
    }

    if (!raw) return null;
    const parsed = JSON.parse(raw) as DiscoverSearchCache;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      active: parsed.active ?? null,
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return null;
  }
}

function writeCache(workspaceId: string, cache: DiscoverSearchCache) {
  if (!canUseStorage()) return;
  const id = workspaceId || "global";
  try {
    const key = storageKey(id);
    localStorage.setItem(key, JSON.stringify(cache));
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(key, JSON.stringify(cache));
    }
  } catch {
    // Ignore quota / private mode errors.
  }
}

export function promptsAreExactMatch(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  return String(left || "").trim() === String(right || "").trim();
}

function keepAgentFields(
  entry: DiscoverSearchEntry,
  previous: DiscoverSearchEntry | null | undefined,
): DiscoverSearchEntry {
  if (!previous || entry.searchedAt !== previous.searchedAt) return entry;
  return {
    ...entry,
    jobId: entry.jobId ?? previous.jobId,
    agentExpected: entry.agentExpected ?? previous.agentExpected,
    agentStatus: entry.agentStatus ?? previous.agentStatus,
    agentResults: entry.agentResults ?? previous.agentResults,
  };
}

export function saveDiscoverSearchSession(
  workspaceId: string,
  entry: DiscoverSearchEntry,
) {
  const existing = loadDiscoverSearchCache(workspaceId);
  const previous = (existing?.history || []).find((h) =>
    promptsAreExactMatch(h.prompt, entry.prompt),
  );
  const stored = keepAgentFields(entry, previous);
  const history = [
    stored,
    ...(existing?.history || []).filter(
      (h) => !promptsAreExactMatch(h.prompt, entry.prompt),
    ),
  ].slice(0, MAX_HISTORY);

  writeCache(workspaceId, {
    active: stored,
    history,
  });
}

export function updateDiscoverSearchAgentResults(
  workspaceId: string,
  prompt: string,
  patch: {
    jobId?: string;
    agentExpected?: boolean;
    agentStatus?: string;
    agentResults?: unknown[];
  },
) {
  const existing = loadDiscoverSearchCache(workspaceId);
  if (!existing) return;
  const matches = (entry: DiscoverSearchEntry | null | undefined) =>
    promptsAreExactMatch(entry?.prompt, prompt);
  if (!matches(existing.active) && !existing.history.some((entry) => matches(entry))) {
    return;
  }
  const apply = (entry: DiscoverSearchEntry): DiscoverSearchEntry =>
    matches(entry)
      ? {
          ...entry,
          jobId: patch.jobId ?? entry.jobId,
          agentExpected: patch.agentExpected ?? entry.agentExpected,
          agentStatus: patch.agentStatus ?? entry.agentStatus,
          agentResults: patch.agentResults ?? entry.agentResults,
        }
      : entry;
  writeCache(workspaceId, {
    active: existing.active ? apply(existing.active) : null,
    history: existing.history.map(apply),
  });
}

export function updateActiveDiscoverSearchResults(
  workspaceId: string,
  results: unknown[],
) {
  const existing = loadDiscoverSearchCache(workspaceId);
  if (!existing?.active) return;

  const active = { ...existing.active, results };
  const history = existing.history.map((h) =>
    promptsAreExactMatch(h.prompt, active.prompt) ? { ...h, results } : h,
  );

  writeCache(workspaceId, { active, history });
}

export function clearActiveDiscoverSearch(workspaceId: string) {
  const existing = loadDiscoverSearchCache(workspaceId);
  if (!existing) return;
  writeCache(workspaceId, { ...existing, active: null });
}

export function findDiscoverSearchEntry(
  workspaceId: string,
  prompt: string,
): DiscoverSearchEntry | null {
  const cache = loadDiscoverSearchCache(workspaceId);
  if (!cache) return null;
  const needle = String(prompt || "").trim();
  if (!needle) return null;
  if (promptsAreExactMatch(cache.active?.prompt, needle)) return cache.active;
  return (
    cache.history.find((h) => promptsAreExactMatch(h.prompt, needle)) ?? null
  );
}

export function clearDiscoverSearchHistory(workspaceId: string) {
  const existing = loadDiscoverSearchCache(workspaceId);
  writeCache(workspaceId, {
    active: existing?.active ?? null,
    history: [],
  });
}

export function formatDiscoverSearchAge(searchedAt: number) {
  const diffMs = Date.now() - searchedAt;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
