import {
  filterAndRankByPrompt,
  normalizeDiscoverPrompt,
  promptSearchTokens,
  scoreDiscoverRowAgainstPrompt,
} from "./discoverPromptMatch";

describe("discoverPromptMatch", () => {
  it("tokenizes prompts and drops stopwords", () => {
    expect(promptSearchTokens("SaaS conferences in Europe under $20k")).toEqual([
      "saas",
      "europe",
      "20k",
    ]);
    expect(promptSearchTokens("cyber security")).toEqual(["cyber", "security"]);
  });

  it("normalizes common location typos in prompts", () => {
    expect(normalizeDiscoverPrompt("find saas events in united sates")).toBe(
      "find saas events in united states",
    );
    expect(promptSearchTokens("find saas events in united sates")).toEqual([
      "saas",
      "united",
      "states",
    ]);
  });

  it("scores compound cybersecurity industry for cyber + security", () => {
    const score = scoreDiscoverRowAgainstPrompt(
      {
        name: "InfoSec World",
        industry: "cybersecurity",
        short_description: "Security leaders",
      },
      "cyber security",
    );
    expect(score).toBeGreaterThan(0);
  });

  it("keeps the API result order instead of applying a second filter", () => {
    const rows = [
      { id: "hr", name: "TechHR India 2026", industry: "hrtech" },
      { id: "talent", name: "Talent Summit", industry: "talent" },
      { id: "martech", name: "The MarTech Summit", industry: "martech" },
    ];
    expect(
      filterAndRankByPrompt(
        rows,
        "find b2b hr and hr technology in india, southeast asia and europe",
      ).map((row) => row.id),
    ).toEqual(["hr", "talent", "martech"]);
  });
});
