import {
  formatAttributionSummary,
} from "../formAttribution";

describe("formatAttributionSummary", () => {
  it("joins utm_source and utm_medium", () => {
    expect(
      formatAttributionSummary({
        utm_source: "linkedin",
        utm_medium: "social",
      }),
    ).toBe("linkedin / social");
  });

  it("falls back to referrer host", () => {
    expect(
      formatAttributionSummary({
        referrer: "https://customer.com/pricing",
      }),
    ).toBe("customer.com");
  });

  it("returns dash when empty", () => {
    expect(formatAttributionSummary(null)).toBe("—");
  });
});
