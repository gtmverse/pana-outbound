import { growthLabel, hasIndividualDashboardUsage } from "../../lib/individualAnalytics";

describe("hasIndividualDashboardUsage", () => {
  it("is false for empty dashboard", () => {
    expect(
      hasIndividualDashboardUsage({
        contacts: 0,
        meetings: 0,
        activity: [
          { day: "2026-01-01", contacts: 0, views: 0, scans: 0 },
        ],
      }),
    ).toBe(false);
  });

  it("is true when contacts exist", () => {
    expect(
      hasIndividualDashboardUsage({
        contacts: 1,
        meetings: 0,
        activity: [],
      }),
    ).toBe(true);
  });

  it("is true when activity has views or scans", () => {
    expect(
      hasIndividualDashboardUsage({
        contacts: 0,
        meetings: 0,
        activity: [{ day: "2026-01-01", contacts: 0, views: 2, scans: 0 }],
      }),
    ).toBe(true);
  });
});

describe("growthLabel", () => {
  it("labels a period that starts from zero as new", () => {
    expect(growthLabel(4, 0)).toBe("New");
  });

  it("labels an increase against the previous period", () => {
    expect(growthLabel(12, 10)).toBe("+20%");
  });

  it("labels a decrease against the previous period", () => {
    expect(growthLabel(5, 10)).toBe("-50%");
  });

  it("labels an unchanged period as zero", () => {
    expect(growthLabel(3, 3)).toBe("0%");
    expect(growthLabel(0, 0)).toBe("0%");
  });
});
