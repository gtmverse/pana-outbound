import { docsUrl, DOCS_BASE_URL } from "../docsUrl";

describe("docsUrl", () => {
  it("uses production docs base by default", () => {
    expect(DOCS_BASE_URL).toBe("https://docs.events.pana.space");
  });

  it("builds paths under /events/", () => {
    expect(docsUrl("guides/integrations/overview")).toBe(
      "https://docs.events.pana.space/events/guides/integrations/overview",
    );
    expect(docsUrl("/events/api/intro")).toBe(
      "https://docs.events.pana.space/events/api/intro",
    );
    expect(docsUrl("/docs/api/intro")).toBe(
      "https://docs.events.pana.space/events/api/intro",
    );
  });

  it("returns base URL for empty path", () => {
    expect(docsUrl()).toBe("https://docs.events.pana.space");
  });
});
