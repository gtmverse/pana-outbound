import {
  ensureAbsolutePublicUrl,
  getEffectiveShareUrl,
} from "../businessCardShareUrl";
import { normalizePublicOrigin, getSharePlatformOrigin, getAppOrigin } from "../publicBaseDomain";

describe("normalizePublicOrigin", () => {
  it("adds https:// to hostname-only values", () => {
    expect(normalizePublicOrigin("events.pana.space")).toBe(
      "https://events.pana.space",
    );
  });

  it("preserves existing https origins", () => {
    expect(normalizePublicOrigin("https://events.pana.space/")).toBe(
      "https://events.pana.space",
    );
  });

  it("uses http for localhost", () => {
    expect(normalizePublicOrigin("localhost:3001")).toBe(
      "http://localhost:3001",
    );
  });
});

describe("business card share URLs", () => {
  const prevEnv = process.env;

  beforeEach(() => {
    process.env = { ...prevEnv };
    delete process.env.NEXT_PUBLIC_SHARE_DOMAIN;
    delete process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN;
    delete process.env.NEXT_PUBLIC_APP_DOMAIN;
  });

  afterAll(() => {
    process.env = prevEnv;
  });

  it("ensureAbsolutePublicUrl adds scheme to host+path", () => {
    expect(
      ensureAbsolutePublicUrl(
        "events.pana.space/bc/011f60b6-1926-4086-9c38-920f2d7a7553",
      ),
    ).toBe(
      "https://events.pana.space/bc/011f60b6-1926-4086-9c38-920f2d7a7553",
    );
  });

  it("getEffectiveShareUrl prefers share domain for cards", () => {
    process.env.NEXT_PUBLIC_SHARE_DOMAIN = "share.mathiverse.gridapps.in";

    const url = getEffectiveShareUrl({
      cardId: "011f60b6-1926-4086-9c38-920f2d7a7553",
      publicOrigin: "events.pana.space",
    });

    expect(url).toBe(
      "https://share.mathiverse.gridapps.in/bc/011f60b6-1926-4086-9c38-920f2d7a7553",
    );
  });

  it("getEffectiveShareUrl uses workspace subdomain when available", () => {
    process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN = "share.mathiverse.gridapps.in";

    const url = getEffectiveShareUrl({
      cardId: "card-1",
      workspaceSlug: "acme",
      subdomainEnabled: true,
      publicOrigin: "events.pana.space",
    });

    expect(url).toBe("https://acme.share.mathiverse.gridapps.in/bc/card-1");
  });

  it("falls back to APP_DOMAIN with https when share env is unset", () => {
    process.env.NEXT_PUBLIC_APP_DOMAIN = "events.pana.space";

    const url = getEffectiveShareUrl({
      cardId: "011f60b6-1926-4086-9c38-920f2d7a7553",
      publicOrigin: "",
    });

    expect(url).toBe(
      "https://events.pana.space/bc/011f60b6-1926-4086-9c38-920f2d7a7553",
    );
  });

  it("getEffectiveShareUrl falls back to local share app", () => {
    const url = getEffectiveShareUrl({
      publicSlug: "arun",
      publicOrigin: "events.pana.space",
    });

    // publicOrigin is ignored for cards; without share/app env → local share
    expect(url).toBe("http://localhost:3001/bc/arun");
  });

  it("getSharePlatformOrigin / getAppOrigin always include scheme", () => {
    process.env.NEXT_PUBLIC_SHARE_DOMAIN = "share.example.com";
    process.env.NEXT_PUBLIC_APP_DOMAIN = "events.pana.space";

    expect(getSharePlatformOrigin()).toBe("https://share.example.com");
    expect(getAppOrigin()).toBe("https://events.pana.space");
  });
});
