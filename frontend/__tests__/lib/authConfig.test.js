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
    // Brand kit pages are shared: team workspaces open them from the main sidebar.
    expect(isIndividualOnlyWorkspacePath("/business-card")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/business-card/editor")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/email-signature/editor")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/qr-code/editor")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/email-signature")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/qr-code")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/virtual-backgrounds")).toBe(false);
    expect(isIndividualOnlyWorkspacePath("/virtual-backgrounds/editor")).toBe(
      false,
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
