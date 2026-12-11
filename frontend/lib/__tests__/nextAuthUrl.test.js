import {
  googleOAuthCallbackUrl,
  normalizeAppOrigin,
  resolveNextAuthUrl,
} from "../nextAuthUrl";

describe("nextAuthUrl", () => {
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env };
    delete process.env.NEXTAUTH_URL;
    delete process.env.NEXT_PUBLIC_APP_DOMAIN;
    delete process.env.VERCEL_URL;
  });

  afterAll(() => {
    process.env = env;
  });

  it("strips trailing slashes from NEXTAUTH_URL", () => {
    process.env.NEXTAUTH_URL = "https://app.pana.space/";
    expect(resolveNextAuthUrl()).toBe("https://app.pana.space");
  });

  it("falls back to NEXT_PUBLIC_APP_DOMAIN", () => {
    process.env.NEXT_PUBLIC_APP_DOMAIN = "https://app.pana.space/";
    expect(resolveNextAuthUrl()).toBe("https://app.pana.space");
  });

  it("builds Google OAuth callback path", () => {
    expect(googleOAuthCallbackUrl("https://app.pana.space")).toBe(
      "https://app.pana.space/api/auth/callback/google",
    );
  });

  it("normalizes bare hostnames to https origin", () => {
    expect(normalizeAppOrigin("app.pana.space")).toBe(
      "https://app.pana.space",
    );
  });
});
