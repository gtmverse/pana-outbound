import {
  loadDiscoverSearchCache,
  saveDiscoverSearchSession,
  findDiscoverSearchEntry,
  clearDiscoverSearchHistory,
  promptsAreExactMatch,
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
});
