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

  it("always resolves plan segment as individual on Olai", () => {
    expect(resolvePlanSegmentFromQuery({})).toBe("individual");
    expect(resolvePlanSegmentFromQuery({ plan: "team" })).toBe("individual");
    expect(resolvePlanSegmentFromQuery({ allow: "1" })).toBe("individual");
    expect(signupRequestExtrasFromQuery({ plan: "team" })).toMatchObject({
      plan_segment: "individual",
    });
  });

  it("detects team-only workspace paths", () => {
    expect(isTeamOnlyWorkspacePath("/discover")).toBe(true);
    expect(isTeamOnlyWorkspacePath("/events")).toBe(true);
    expect(isTeamOnlyWorkspacePath("/email-campaigns/sequences/1")).toBe(true);
    expect(isTeamOnlyWorkspacePath("/expenses")).toBe(false);
    expect(isTeamOnlyWorkspacePath("/expenses/budgets")).toBe(false);
    expect(isTeamOnlyWorkspacePath("/demo-bookings")).toBe(false);
    expect(isTeamOnlyWorkspacePath("/dashboard")).toBe(true);
    expect(isTeamOnlyWorkspacePath("/business-cards")).toBe(true);
    expect(isTeamOnlyWorkspacePath("/leads")).toBe(false);
    expect(isTeamOnlyWorkspacePath("/meetings")).toBe(false);
    expect(
      isTeamOnlyWorkspacePath("/11111111-1111-1111-1111-111111111111"),
    ).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/home")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/business-card")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/business-card/editor")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/email-signature")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/qr-code")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/virtual-backgrounds")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/virtual-backgrounds/editor")).toBe(
      true,
    );
    expect(isIndividualOnlyWorkspacePath("/meetings")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/expense")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/inbox")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/follow-ups")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/insight")).toBe(true);
    expect(isIndividualOnlyWorkspacePath("/insights")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/dashboard")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/expenses")).toBe(false);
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
    // Unset metadata → individual on Olai (Events app defaults unset to team)
    expect(
      getPlanSegmentFromMe({
        user: { metadata: {} },
        active_workspace: { metadata: {}, plan_segment: "individual" },
      }),
    ).toBe("individual");
    expect(getPlanSegmentFromMe({ user: {}, active_workspace: {} })).toBe(
      "individual",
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
