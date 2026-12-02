import {
  getPlanSegmentFromMe,
  isIndividualOnlyWorkspacePath,
  isPublicSignupEnabled,
  isSignupPageAllowed,
  isTeamOnlyWorkspacePath,
  resolveLoginErrorMessage,
  resolvePlanSegmentFromQuery,
  showGoogleAuth,
  signupRequestExtrasFromQuery,
} from "../../lib/authConfig";

describe("authConfig", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.NEXT_PUBLIC_PUBLIC_SIGNUP_ENABLED;
    delete process.env.NEXT_PUBLIC_SHOW_GOOGLE_AUTH;
    delete process.env.NEXT_PUBLIC_SIGNUP_ACCESS_KEY;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("defaults public signup and google auth to disabled", () => {
    expect(isPublicSignupEnabled()).toBe(false);
    expect(showGoogleAuth()).toBe(false);
  });

  it("allows signup page with invite token or allow flag", () => {
    expect(isSignupPageAllowed({ token: "abc" })).toBe(true);
    expect(isSignupPageAllowed({ allow: "1" })).toBe(true);
    expect(isSignupPageAllowed({ plan: "team" })).toBe(true);
    expect(isSignupPageAllowed({})).toBe(true);
    expect(isSignupPageAllowed({ plan: "individual" })).toBe(true);
  });

  it("allows signup page with matching access key", () => {
    process.env.NEXT_PUBLIC_SIGNUP_ACCESS_KEY = "sales-secret";
    expect(isSignupPageAllowed({ access: "sales-secret" })).toBe(true);
    // Wrong access key still allows individual self-serve /signup
    expect(isSignupPageAllowed({ access: "wrong" })).toBe(true);
  });

  it("resolves plan segment from signup query", () => {
    expect(resolvePlanSegmentFromQuery({})).toBe("team");
    expect(resolvePlanSegmentFromQuery({ plan_segment: "individual" })).toBe(
      "individual",
    );
    expect(resolvePlanSegmentFromQuery({ plan: "team" })).toBe("team");
    expect(resolvePlanSegmentFromQuery({ allow: "1" })).toBe("team");
    expect(signupRequestExtrasFromQuery({ plan: "team" })).toMatchObject({
      plan_segment: "team",
      plan: "team",
    });
  });

  it("has no plan-gated workspace paths in the outbound app", () => {
    for (const path of ["/home", "/leads", "/autopilot", "/accounts", "/email-campaigns/sequences/1", "/demo-bookings"]) {
      expect(isTeamOnlyWorkspacePath(path)).toBe(false);
      expect(isIndividualOnlyWorkspacePath(path)).toBe(false);
    }
  });

  it("resolves plan segment from getMe payload", () => {
    expect(
      getPlanSegmentFromMe({
        user: { metadata: { plan_segment: "team" } },
        active_workspace: { plan_segment: "individual" },
      }),
    ).toBe("team");
    expect(
      getPlanSegmentFromMe({
        user: { metadata: {} },
        active_workspace: {
          metadata: { plan_segment: "individual" },
          plan_segment: "team",
        },
      }),
    ).toBe("individual");
    // Unset / legacy (column may be schema-default individual) → team
    expect(
      getPlanSegmentFromMe({
        user: { metadata: {} },
        active_workspace: { metadata: {}, plan_segment: "individual" },
      }),
    ).toBe("team");
    expect(getPlanSegmentFromMe({ user: {}, active_workspace: {} })).toBe(
      "team",
    );
  });

  it("maps unknown email login errors", () => {
    expect(
      resolveLoginErrorMessage(
        "No account found with this email. Contact support to get access.",
      ),
    ).toContain("No account found with this email");
  });
});
