import {
  loadDiscoverSearchCache,
  saveDiscoverSearchSession,
  findDiscoverSearchEntry,
  clearDiscoverSearchHistory,
  promptsAreExactMatch,
  updateDiscoverSearchAgentResults,
} from "./discoverSearchCache";

describe("discoverSearchCache", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("persists active search session and history in localStorage", () => {
    const entry = {
      prompt: "AI conferences in Mumbai",
      results: [{ id: "1", name: "AI Summit Mumbai" }],
      directoryResults: [],
      searchedAt: Date.now(),
    };

    saveDiscoverSearchSession("ws-123", entry);

    const cached = loadDiscoverSearchCache("ws-123");
    expect(cached).not.toBeNull();
    expect(cached?.active?.prompt).toBe("AI conferences in Mumbai");
    expect(cached?.history.length).toBe(1);

    const found = findDiscoverSearchEntry("ws-123", "AI conferences in Mumbai");
    expect(found).not.toBeNull();
    expect(found?.prompt).toBe("AI conferences in Mumbai");
  });

  it("does not return a different prompt's cached results", () => {
    saveDiscoverSearchSession("ws-123", {
      prompt: "saas events",
      results: [{ id: "old", name: "SaaStr" }],
      directoryResults: [{ id: "old-dir", name: "SaaStr Annual" }],
      searchedAt: Date.now(),
    });

    expect(findDiscoverSearchEntry("ws-123", "cyber security events")).toBeNull();
    expect(findDiscoverSearchEntry("ws-123", "SaaS events")).toBeNull();
    expect(findDiscoverSearchEntry("ws-123", " saas events ")).not.toBeNull();
  });

  it("treats prompts as exact matches only after trim", () => {
    expect(promptsAreExactMatch("saas events", "saas events")).toBe(true);
    expect(promptsAreExactMatch(" saas events ", "saas events")).toBe(true);
    expect(promptsAreExactMatch("saas events", "SaaS events")).toBe(false);
    expect(promptsAreExactMatch("saas events", "")).toBe(false);
  });

  it("migrates existing data from sessionStorage if missing in localStorage", () => {
    const entry = {
      prompt: "SaaS events in Europe",
      results: [{ id: "2", name: "SaaS London" }],
      searchedAt: Date.now(),
    };

    const cacheData = { active: entry, history: [entry] };
    sessionStorage.setItem("discover-search:ws-123", JSON.stringify(cacheData));

    const loaded = loadDiscoverSearchCache("ws-123");
    expect(loaded?.active?.prompt).toBe("SaaS events in Europe");
    expect(localStorage.getItem("discover-search:ws-123")).not.toBeNull();
  });

  it("clears search history while retaining active search", () => {
    const entry = {
      prompt: "Events in US",
      results: [{ id: "3", name: "US Tech Conference" }],
      searchedAt: Date.now(),
    };

    saveDiscoverSearchSession("ws-123", entry);
    clearDiscoverSearchHistory("ws-123");

    const cached = loadDiscoverSearchCache("ws-123");
    expect(cached?.history).toEqual([]);
    expect(cached?.active?.prompt).toBe("Events in US");
  });

  it("updates agent results on the active search and the matching history entry", () => {
    const searchedAt = Date.now();
    saveDiscoverSearchSession("ws-123", {
      prompt: "cybersecurity events",
      results: [],
      directoryResults: [],
      searchedAt,
    });

    updateDiscoverSearchAgentResults("ws-123", "cybersecurity events", {
      jobId: "job-1",
      agentExpected: true,
      agentStatus: "pending",
      agentResults: [{ id: "a", name: "Summit" }],
    });

    const cached = loadDiscoverSearchCache("ws-123");
    expect(cached?.active?.searchedAt).toBe(searchedAt);
    expect(cached?.active?.agentResults).toEqual([{ id: "a", name: "Summit" }]);
    expect(cached?.history[0].jobId).toBe("job-1");
    expect(cached?.history[0].searchedAt).toBe(searchedAt);
  });

  it("does not carry agent results into a later search with the same prompt", () => {
    const firstAt = 1000;
    saveDiscoverSearchSession("ws-123", {
      prompt: "ai events",
      results: [],
      directoryResults: [],
      searchedAt: firstAt,
      jobId: "J1",
      agentExpected: true,
      agentStatus: "pending",
      agentResults: [{ id: "a", name: "Summit" }],
    });

    saveDiscoverSearchSession("ws-123", {
      prompt: "ai events",
      results: [],
      directoryResults: [],
      searchedAt: firstAt,
    });
    const kept = findDiscoverSearchEntry("ws-123", "ai events");
    expect(kept?.jobId).toBe("J1");
    expect(kept?.agentResults).toEqual([{ id: "a", name: "Summit" }]);

    saveDiscoverSearchSession("ws-123", {
      prompt: "ai events",
      results: [],
      directoryResults: [],
      searchedAt: 2000,
    });
    const fresh = findDiscoverSearchEntry("ws-123", "ai events");
    expect(fresh?.jobId).toBeUndefined();
    expect(fresh?.agentResults).toBeUndefined();
  });

  it("keeps the strong flag when a search is saved and restored", () => {
    saveDiscoverSearchSession("ws-123", {
      prompt: "HR tech events in Europe 2027",
      results: [],
      directoryResults: [
        { id: "strong-1", name: "Berlin", strong: true },
        { id: "related-1", name: "Paris", strong: false },
      ],
      searchedAt: 42,
    });
    const cached = loadDiscoverSearchCache("ws-123");
    expect(cached?.active?.directoryResults).toEqual([
      { id: "strong-1", name: "Berlin", strong: true },
      { id: "related-1", name: "Paris", strong: false },
    ]);
    expect(cached?.history[0].directoryResults?.[1]).toMatchObject({ id: "related-1", strong: false });
  });

  it("still loads an older entry that has no agent fields", () => {
    const entry = {
      prompt: "old search",
      results: [{ id: "1" }],
      searchedAt: 10,
    };
    localStorage.setItem(
      "discover-search:ws-old",
      JSON.stringify({ active: entry, history: [entry] }),
    );
    const loaded = loadDiscoverSearchCache("ws-old");
    expect(loaded?.active?.prompt).toBe("old search");
    expect(loaded?.active?.agentResults).toBeUndefined();
  });
});
