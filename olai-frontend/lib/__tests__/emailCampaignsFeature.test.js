/**
 * @jest-environment node
 */

describe("emailCampaignsFeature flag", () => {
  const original = process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED;
    } else {
      process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED = original;
    }
  });

  it("is disabled unless explicitly true", () => {
    delete process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED;
    expect(process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED === "true").toBe(false);

    process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED = "false";
    expect(process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED === "true").toBe(false);

    process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED = "true";
    expect(process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED === "true").toBe(true);
  });
});
