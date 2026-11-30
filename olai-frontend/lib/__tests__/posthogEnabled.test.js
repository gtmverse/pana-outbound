import { isExcludedAnalyticsEmail } from "../posthogEnabled";

describe("isExcludedAnalyticsEmail", () => {
  it("excludes mathiverse.com addresses", () => {
    expect(isExcludedAnalyticsEmail("person@mathiverse.com")).toBe(true);
    expect(isExcludedAnalyticsEmail("  Person@Mathiverse.COM  ")).toBe(true);
  });

  it("does not exclude other domains", () => {
    expect(isExcludedAnalyticsEmail("person@pana.space")).toBe(false);
    expect(isExcludedAnalyticsEmail("mathiverse.com@other.com")).toBe(false);
    expect(isExcludedAnalyticsEmail("person@mathiverse.com.example")).toBe(
      false,
    );
  });

  it("ignores missing or invalid values", () => {
    expect(isExcludedAnalyticsEmail(null)).toBe(false);
    expect(isExcludedAnalyticsEmail("")).toBe(false);
    expect(isExcludedAnalyticsEmail("not-an-email")).toBe(false);
  });
});
