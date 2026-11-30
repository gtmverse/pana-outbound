import {
  INDIVIDUAL_FEATURE_COMPARISON,
  individualCheckoutPlans,
  olaiComparisonPlans,
  planIdFromBilling,
  planLabelFromBilling,
  planRank,
  segmentForPlanId,
  stripeLookupKeyForPlan,
} from "../pricingPlans";

describe("Pana Olai pricing plans", () => {
  it("maps Olai tiers without confusing them with legacy / team plans", () => {
    expect(planIdFromBilling({ plan_tier: "olai_pro" })).toBe("olai_pro");
    expect(planIdFromBilling({ plan_tier: "olai_team" })).toBe("olai_team");
    expect(planIdFromBilling({ plan_tier: "olai_enterprise" })).toBe("olai_enterprise");
    expect(planIdFromBilling({ plan_tier: "individual_solo" })).toBe("solo");
    expect(planIdFromBilling({ plan_tier: "individual_pro" })).toBe("pro");
    expect(planIdFromBilling({ plan_tier: "team_enterprise" })).toBe("enterprise");
    expect(planIdFromBilling({ plan_tier: "free" })).toBe("free");
  });

  it("labels plans with the pricing sheet names", () => {
    expect(planLabelFromBilling({ plan_tier: "individual_solo" }, "x")).toBe("Starter");
    expect(planLabelFromBilling({ plan_tier: "olai_pro" }, "x")).toBe("Pro");
    expect(planLabelFromBilling({ plan_tier: "olai_team" }, "x")).toBe("Team");
  });

  it("builds Stripe lookup keys per interval", () => {
    expect(stripeLookupKeyForPlan("solo", "india", "yearly")).toBe("individual_solo_usd_yearly");
    expect(stripeLookupKeyForPlan("olai_pro", "us", "monthly")).toBe("olai_pro_usd_monthly");
    expect(stripeLookupKeyForPlan("olai_team", "india", "yearly")).toBe("olai_team_usd_yearly");
    expect(stripeLookupKeyForPlan("olai_enterprise")).toBeNull();
  });

  it("ranks plans in upgrade order", () => {
    const ranks = ["free", "solo", "olai_pro", "olai_team", "olai_enterprise"].map(planRank);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    expect(new Set(ranks).size).toBe(ranks.length);
  });

  it("keeps Starter first for the onboarding paywall", () => {
    expect(individualCheckoutPlans().map((p) => p.id)).toEqual([
      "solo",
      "olai_pro",
      "olai_team",
      "olai_enterprise",
    ]);
    expect(segmentForPlanId("olai_team")).toBe("individual");
  });

  it("has a value for every plan on every comparison row", () => {
    const ids = olaiComparisonPlans().map((p) => p.id);
    expect(ids).toEqual(["free", "solo", "olai_pro", "olai_team", "olai_enterprise"]);
    for (const row of INDIVIDUAL_FEATURE_COMPARISON) {
      if (row.type !== "feature") continue;
      for (const id of ids) {
        expect(row.values).toHaveProperty(id);
      }
    }
  });
});
