import {
  isPublicSignupEnabled,
  isSignupPageAllowed,
  resolveLoginErrorMessage,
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
    expect(isSignupPageAllowed({ plan: "individual" })).toBe(false);
  });

  it("allows signup page with matching access key", () => {
    process.env.NEXT_PUBLIC_SIGNUP_ACCESS_KEY = "sales-secret";
    expect(isSignupPageAllowed({ access: "sales-secret" })).toBe(true);
    // Wrong access key still allows the open /signup
    expect(isSignupPageAllowed({ access: "wrong" })).toBe(true);
  });

  it("always signs up into a team workspace", () => {
    expect(signupRequestExtrasFromQuery({})).toMatchObject({
      plan_segment: "team",
      plan: "team",
    });
    expect(signupRequestExtrasFromQuery({ allow: "1" })).toMatchObject({
      plan_segment: "team",
      sales_allow: true,
    });
  });

  it("maps unknown email login errors", () => {
    expect(
      resolveLoginErrorMessage(
        "No account found with this email. Contact support to get access.",
      ),
    ).toContain("No account found with this email");
  });
});
