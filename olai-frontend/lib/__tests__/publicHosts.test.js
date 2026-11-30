import { getWorkspacePublicOriginFromHosts } from "../publicHosts";
import { getPublicShareUrl } from "../publicShareUrl";
import { getFormEmbedScriptUrl } from "../formEmbedScript";

describe("public share origin resolution", () => {
  const prevEnv = process.env;

  beforeEach(() => {
    process.env = { ...prevEnv };
    delete process.env.NEXT_PUBLIC_SHARE_DOMAIN;
    delete process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN;
    delete process.env.NEXT_PUBLIC_APP_DOMAIN;
    delete process.env.NEXT_PUBLIC_FORM_EMBED_SCRIPT_URL;
  });

  afterAll(() => {
    process.env = prevEnv;
  });

  it("uses active custom domain when configured", () => {
    const origin = getWorkspacePublicOriginFromHosts(
      "acme",
      true,
      [
        {
          id: "1",
          hostname: "forms.acme.com",
          service_type: "forms",
          is_primary: true,
          status: "active",
        },
      ],
      "forms",
    );

    expect(origin).toBe("https://forms.acme.com");
  });

  it("uses workspace subdomain when PUBLIC_BASE_DOMAIN and slug are set", () => {
    process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN = "share.mathiverse.gridapps.in";

    const origin = getWorkspacePublicOriginFromHosts("acme", true, [], "forms");

    expect(origin).toBe("https://acme.share.mathiverse.gridapps.in");
  });

  it("uses flat share URL when only SHARE_DOMAIN is set (no wildcard base)", () => {
    process.env.NEXT_PUBLIC_SHARE_DOMAIN =
      "share-staging-event-management-gridapps.vercel.app";

    const origin = getWorkspacePublicOriginFromHosts(
      "gridapps-3",
      true,
      [],
      "forms",
    );

    expect(origin).toBe(
      "https://share-staging-event-management-gridapps.vercel.app",
    );
  });

  it("uses flat share URL on vercel.app even when PUBLIC_BASE_DOMAIN is set", () => {
    process.env.NEXT_PUBLIC_SHARE_DOMAIN =
      "share-staging-event-management-gridapps.vercel.app";
    process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN =
      "share-staging-event-management-gridapps.vercel.app";

    const url = getPublicShareUrl({
      workspaceSlug: "gridapps-3",
      subdomainEnabled: true,
      type: "form",
      id: "abc123",
      embed: true,
    });

    expect(url).toBe(
      "https://share-staging-event-management-gridapps.vercel.app/f/abc123?embed=1",
    );
  });

  it("falls back to NEXT_PUBLIC_SHARE_DOMAIN when subdomain is disabled", () => {
    process.env.NEXT_PUBLIC_SHARE_DOMAIN =
      "https://share.mathiverse.gridapps.in";

    const origin = getWorkspacePublicOriginFromHosts(
      "acme",
      false,
      [],
      "forms",
    );

    expect(origin).toBe("https://share.mathiverse.gridapps.in");
  });

  it("falls back to share env when slug is missing", () => {
    process.env.NEXT_PUBLIC_SHARE_DOMAIN = "share.mathiverse.gridapps.in";

    const url = getPublicShareUrl({
      workspaceSlug: null,
      subdomainEnabled: true,
      type: "form",
      id: "abc123",
      embed: true,
    });

    expect(url).toBe(
      "https://share.mathiverse.gridapps.in/f/abc123?embed=1",
    );
  });

  it("uses share env for embed.js script URL", () => {
    process.env.NEXT_PUBLIC_SHARE_DOMAIN = "share.mathiverse.gridapps.in";

    expect(getFormEmbedScriptUrl()).toBe(
      "https://share.mathiverse.gridapps.in/embed.js",
    );
  });

  it("defaults to local share app when share env is unset", () => {
    const origin = getWorkspacePublicOriginFromHosts(
      "acme",
      true,
      [],
      "share",
    );

    expect(origin).toBe("http://localhost:3001");
  });

  it("falls back to APP_DOMAIN with https when share env is unset", () => {
    process.env.NEXT_PUBLIC_APP_DOMAIN = "events.pana.space";

    const origin = getWorkspacePublicOriginFromHosts(
      "acme",
      true,
      [],
      "business_cards",
    );

    expect(origin).toBe("https://events.pana.space");
  });
});
