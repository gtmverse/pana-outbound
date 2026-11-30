import { discoverDetailSections } from "@/lib/discoverDetailSections";

describe("discoverDetailSections", () => {
  test("an AI row with only key info has no body column", () => {
    const sections = discoverDetailSections({
      event_name: "HR Vision London",
      city: "London",
      country: "United Kingdom",
      icp_fit_reason: "Matches the HR team",
      payload: { icp_fit_reason: "Matches the HR team" },
    });
    expect(sections.hasBody).toBe(false);
    expect(sections.venueLine).toBe("London, United Kingdom");
  });

  test("an enriched AI row shows the venue and a description", () => {
    const sections = discoverDetailSections({
      city: "London",
      country: "United Kingdom",
      venue_name: "Courthouse Hotel Shoreditch",
      event_description: "A future of work conference on HR tech and leadership.",
      format: "in_person",
      payload: {},
    });
    expect(sections.hasBody).toBe(true);
    expect(sections.venueLine).toContain("Courthouse Hotel Shoreditch");
    expect(sections.formatLabel).toBe("in_person");
  });

  test("a curated row with only a speaker count still has a body", () => {
    const sections = discoverDetailSections({
      source: "directory",
      speaker_count: "42",
      payload: {},
    });
    expect(sections.hasBody).toBe(true);
  });

  test("a row with only who should not attend still has a body", () => {
    const sections = discoverDetailSections({
      who_should_not_attend: "Not for students",
      payload: {},
    });
    expect(sections.hasBody).toBe(true);
  });

  test("a curated row still shows its description", () => {
    const sections = discoverDetailSections({
      source: "directory",
      city: "Paris",
      payload: { event_description: "A published directory description." },
    });
    expect(sections.hasBody).toBe(true);
    expect(sections.description).toBe("A published directory description.");
  });
});