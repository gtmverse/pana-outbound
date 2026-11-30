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

  it("keeps hr and prefers HR Tech over MarTech for HR prompts", () => {
    const tokens = promptSearchTokens(
      "find b2b hr and hr technology in india, southeast asia and europe",
    );
    expect(tokens).toContain("hr");
    expect(tokens).toContain("technology");

    const rows = [
      {
        id: "hr",
        source: "directory",
        name: "TechHR India 2026",
        location: "Bengaluru, India",
        region: "apac",
        industry: "hrtech",
        short_description: "HR technology conference",
      },
      {
        id: "unleash",
        source: "directory",
        name: "UNLEASH World 2026",
        location: "Paris, France",
        region: "europe",
        industry: "hr-tech-and-future-of-work",
      },
      {
        id: "madrid",
        source: "directory",
        name: "Tech Show Madrid 2026",
        location: "Madrid, Spain",
        region: "europe",
        industry: "saas",
        short_description:
          "Spain's largest enterprise technology event across AI, cloud, cybersecurity, eCommerce, digital marketing, and HR technology.",
      },
      {
        id: "martech",
        source: "directory",
        name: "The MarTech Summit Bangkok 2026",
        location: "Bangkok, Thailand",
        region: "apac",
        industry: "martech",
        short_description: "B2B marketing technology summit in Southeast Asia",
      },
      {
        id: "auto",
        source: "directory",
        name: "Automotive Parts Expo 2026",
        location: "Warsaw, Poland",
        region: "europe",
        industry: "automotive",
      },
    ];
    const ranked = filterAndRankByPrompt(
      rows,
      "find b2b hr and hr technology in india, southeast asia and europe",
    );
    expect(ranked.map((r) => r.id).sort()).toEqual(["hr", "unleash"]);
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

  it("keeps US SaaS events for a typo'd united states prompt", () => {
    const rows = [
      {
        id: "1",
        source: "directory",
        name: "SaaStr Annual 2026",
        location: "San Francisco, CA, USA",
        region: "north_america",
        industry: "SaaS",
      },
      {
        id: "2",
        source: "directory",
        name: "SaaStr Europa",
        location: "London, UK",
        region: "europe",
        industry: "SaaS",
      },
    ];
    const ranked = filterAndRankByPrompt(
      rows,
      "find saas events in united sates",
    );
    expect(ranked.map((r) => r.id)).toEqual(["1"]);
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

  it("filters unrelated curated rows from a prompt", () => {
    const rows = [
      {
        id: "1",
        source: "directory",
        name: "AMD Advancing AI",
        industry: "tech",
      },
      {
        id: "2",
        source: "directory",
        name: "Cyber Security Summit",
        industry: "cybersecurity",
      },
      {
        id: "3",
        source: "directory",
        name: "Online Retailer",
        industry: "retail",
      },
    ];
    const ranked = filterAndRankByPrompt(rows, "cyber security");
    expect(ranked.map((r) => r.id)).toEqual(["2"]);
  });

  it("filters out events from conflicting regions when a region prompt is given", () => {
    const rows = [
      {
        id: "1",
        name: "SaaStr Europa",
        location: "London, UK",
        region: "europe",
        industry: "SaaS",
      },
      {
        id: "2",
        name: "SaaStr Annual",
        location: "San Francisco, CA, USA",
        region: "north_america",
        industry: "SaaS",
        short_description: "Also attracts attendees from Europe",
      },
      {
        id: "3",
        name: "Asia SaaS Summit",
        location: "Singapore",
        region: "apac",
        industry: "SaaS",
      },
      {
        id: "4",
        name: "AI Discovered US Event",
        payload: {
          venue: {
            name: "San Mateo Event Center",
            city: "San Mateo",
            country: "USA",
            region: "north_america",
          },
        },
        industry: "SaaS",
      },
    ];
    const ranked = filterAndRankByPrompt(rows, "SaaS events in Europe");
    expect(ranked.map((r) => r.id)).toEqual(["1"]);
  });

  it("filters out Singapore events when prompt explicitly requests Bangalore", () => {
    const rows = [
      {
        id: "1",
        name: "Future Leaders Awards & Conference 2026 (AI & Cybersecurity Track)",
        location: "Singapore",
        region: "apac",
        industry: "AI",
      },
      {
        id: "2",
        name: "Cyber Secure Singapore 2026",
        location: "Singapore",
        region: "apac",
        industry: "Cybersecurity",
      },
      {
        id: "3",
        name: "Bangalore AI & Tech Summit 2026",
        location: "Bangalore, India",
        region: "apac",
        industry: "AI",
      },
    ];
    const ranked = filterAndRankByPrompt(rows, "AI events in Bangalore this month");
    expect(ranked.map((r) => r.id)).toEqual(["3"]);
  });

  it("shows only Mumbai for 'Mumbai, India' prompt and excludes other Indian cities", () => {
    const rows = [
      { id: "mumbai", name: "Tech Mumbai 2026", location: "Mumbai, India", region: "apac" },
      { id: "bangalore", name: "SaaS Bangalore 2026", location: "Bangalore, India", region: "apac" },
      { id: "delhi", name: "Delhi Commerce Expo", location: "New Delhi, India", region: "apac" },
      { id: "chennai", name: "Chennai Dev Summit", location: "Chennai, India", region: "apac" },
    ];
    const ranked = filterAndRankByPrompt(rows, "Mumbai, India");
    expect(ranked.map((r) => r.id)).toEqual(["mumbai"]);
  });

  it("shows both US and Europe events for 'US and Europe' prompt", () => {
    const rows = [
      { id: "us1", name: "SaaS North America", location: "San Francisco, CA", region: "north_america" },
      { id: "eu1", name: "SaaS Europe Summit", location: "London, UK", region: "europe" },
      { id: "asia1", name: "SaaS Asia Expo", location: "Singapore", region: "apac" },
    ];
    const ranked = filterAndRankByPrompt(rows, "SaaS events in US and Europe");
    const ids = ranked.map((r) => r.id);
    expect(ids).toContain("us1");
    expect(ids).toContain("eu1");
    expect(ids).not.toContain("asia1");
  });

  it("matches all US events including Dallas and Houston for 'events in US' prompt", () => {
    const rows = [
      { id: "dallas", name: "Dallas Tech Expo", location: "Dallas, TX", region: "north_america" },
      { id: "houston", name: "Houston Energy Summit", location: "Houston, TX", region: "north_america" },
      { id: "london", name: "London Tech Week", location: "London, UK", region: "europe" },
    ];
    const ranked = filterAndRankByPrompt(rows, "events in US");
    const ids = ranked.map((r) => r.id);
    expect(ids).toContain("dallas");
    expect(ids).toContain("houston");
    expect(ids).not.toContain("london");
  });

  it("lists only SaaS events for a saas prompt", () => {
    const rows = [
      {
        id: "saas",
        name: "SaaStr Annual",
        industry: "SaaS",
        location: "San Francisco",
      },
      {
        id: "retail",
        name: "Retail Expo",
        industry: "retail",
        location: "Las Vegas",
      },
      {
        id: "health",
        name: "Healthcare Summit",
        industry: "healthcare",
        short_description: "Hospital operators",
      },
      {
        id: "synonym",
        name: "Cloud Buyer Forum",
        industry: "software as a service",
      },
    ];
    const ranked = filterAndRankByPrompt(rows, "saas events");
    expect(ranked.map((r) => r.id).sort()).toEqual(["saas", "synonym"]);
  });

  it("shows other events in the city when no exact topic match is left", () => {
    const rows = [
      {
        id: "mlcon",
        name: "MLCon Berlin 2026",
        industry: "ai-and-machine-learning",
        location: "berlin",
      },
      {
        id: "vegas",
        name: "Retail Expo",
        industry: "retail",
        location: "Las Vegas",
      },
    ];
    const ranked = filterAndRankByPrompt(rows, "saas events in berlin");
    expect(ranked.map((r) => r.id)).toEqual(["mlcon"]);
  });

  it("keeps saas-only AI rows for 'ai and saas in america' (vertical OR)", () => {
    const rows = [
      {
        id: "saastr",
        event_name: "SaaStr AI Annual 2027",
        category: "SaaS / Software",
        region: "north_america",
        city: "San Mateo",
        country: "USA",
        validation_status: "verified",
      },
      {
        id: "aws",
        event_name: "AWS re:Invent 2026",
        category: "SaaS / Software",
        region: "north_america",
        city: "Las Vegas",
        country: "USA",
        validation_status: "needs_review",
        payload: {
          icp_fit_reason: "High density of cloud computing and SaaS professionals",
        },
      },
      {
        id: "hr",
        event_name: "HR Technology Conference 2026",
        category: "HR",
        region: "north_america",
        city: "Las Vegas",
        country: "USA",
        validation_status: "verified",
      },
    ];
    const ranked = filterAndRankByPrompt(
      rows,
      "upcoming ai and saas events in america",
    );
    expect(ranked.map((r) => r.id).sort()).toEqual(["aws", "saastr"]);
  });
});

