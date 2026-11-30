const {
  apiConnectOrigins,
  buildCspPolicy,
  cspHeaders,
  resolveCspMode,
  hstsHeaderValue,
} = require("../../security/csp");

describe("csp", () => {
  const env = { ...process.env };

  afterEach(() => {
    process.env = { ...env };
  });

  it("includes API and WebSocket origins from NEXT_PUBLIC_API_URL", () => {
    const origins = apiConnectOrigins("https://api.example.com/api");
    expect(origins).toContain("https://api.example.com");
    expect(origins).toContain("wss://api.example.com");
  });

  it("builds policy with frame-ancestors", () => {
    process.env.NEXT_PUBLIC_API_URL = "https://api.example.com/api";
    const policy = buildCspPolicy({ frameAncestors: "'self' https:" });
    expect(policy).toContain("frame-ancestors 'self' https:");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("https://api.example.com");
  });

  it("allows Stripe checkout hosts", () => {
    const policy = buildCspPolicy();
    expect(policy).toContain("https://checkout.stripe.com");
    expect(policy).toContain("https://api.stripe.com");
  });

  it("allows the AI Notetaker voice host from NEXT_PUBLIC_VOICE_WS_URL", () => {
    process.env.NEXT_PUBLIC_VOICE_WS_URL =
      "wss://voice-realtime-production-37c0.up.railway.app/ws/voice/";
    const policy = buildCspPolicy();
    expect(policy).toMatch(
      /connect-src[^;]*wss:\/\/voice-realtime-production-37c0\.up\.railway\.app/,
    );
  });

  it("allows S3 and Supabase in connect-src for presigned uploads", () => {
    const policy = buildCspPolicy();
    expect(policy).toMatch(/connect-src[^;]*https:\/\/\*\.amazonaws\.com/);
    expect(policy).toMatch(/connect-src[^;]*https:\/\/\*\.supabase\.co/);
  });

  it("returns enforcing header in production by default", () => {
    process.env.NODE_ENV = "production";
    delete process.env.CSP_MODE;
    delete process.env.CSP_ENFORCE;
    expect(resolveCspMode()).toBe("enforce");
    const headers = cspHeaders();
    expect(headers.some((h) => h.key === "Content-Security-Policy")).toBe(true);
  });

  it("returns report-only in development by default", () => {
    process.env.NODE_ENV = "development";
    delete process.env.CSP_MODE;
    delete process.env.CSP_ENFORCE;
    expect(resolveCspMode()).toBe("report-only");
  });

  it("supports nonce-based script-src", () => {
    const policy = buildCspPolicy({ nonce: "abc123" });
    expect(policy).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it("omits HSTS preload when HSTS_PRELOAD=false", () => {
    process.env.HSTS_PRELOAD = "false";
    expect(hstsHeaderValue()).not.toContain("preload");
  });
});
