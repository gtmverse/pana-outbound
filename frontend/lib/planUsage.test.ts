import {
  adjustUsageBucket,
  contactsLimitReachedMessage,
  formatUsagePair,
  hasEmailCampaignsEntitlement,
  hasEmailTemplatesEntitlement,
  isUsageAtLimit,
  usageRemaining,
} from "./planUsage";

describe("planUsage", () => {
  it("formats used/limit pairs", () => {
    expect(formatUsagePair({ used: 3, limit: 10 })).toBe("3 / 10");
    expect(formatUsagePair({ used: 5, limit: null })).toBe("5 / Unlimited");
  });

  it("detects exhausted quotas", () => {
    expect(isUsageAtLimit({ used: 10, limit: 10 })).toBe(true);
    expect(isUsageAtLimit({ used: 9, limit: 10 })).toBe(false);
    expect(isUsageAtLimit({ used: 100, limit: null })).toBe(false);
  });

  it("describes a reached contacts limit", () => {
    expect(contactsLimitReachedMessage({ used: 10, limit: 10 })).toBe(
      "Your plan includes 10 contacts and you've reached the limit (10 / 10). Upgrade to add more.",
    );
  });

  it("optimistically adjusts a usage bucket", () => {
    const next = adjustUsageBucket(
      { usage: { contacts: { used: 10, limit: 10 } } },
      "contacts",
      -1,
    );
    expect(next?.usage?.contacts).toEqual({ used: 9, limit: 10 });
  });

  it("computes remaining", () => {
    expect(usageRemaining({ used: 4, limit: 10 })).toBe(6);
    expect(usageRemaining({ used: 12, limit: 10 })).toBe(0);
    expect(usageRemaining({ used: 1, limit: null })).toBeNull();
  });

  it("recognizes email campaign entitlements", () => {
    expect(
      hasEmailCampaignsEntitlement({
        features: { email_campaigns: true },
      }),
    ).toBe(true);
    expect(
      hasEmailCampaignsEntitlement({
        features: { campaign_hub: true },
      }),
    ).toBe(true);
    expect(
      hasEmailCampaignsEntitlement({
        features: { email_campaigns: false, campaign_hub: false },
      }),
    ).toBe(false);
  });

  it("recognizes email template entitlements", () => {
    expect(
      hasEmailTemplatesEntitlement({
        features: { email_templates: false },
      }),
    ).toBe(false);
    expect(
      hasEmailTemplatesEntitlement({
        features: { email_templates: "basic" },
      }),
    ).toBe(true);
    expect(
      hasEmailTemplatesEntitlement({
        features: { email_templates: "advanced" },
      }),
    ).toBe(true);
  });
});
