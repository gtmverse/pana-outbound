import {
  findConnection,
  frontendOAuthRedirectUri,
  normalizeOAuthOrigin,
  scopedWebhookUrl,
} from "../client";

describe("integrations client helpers", () => {
  it("normalizes 127.0.0.1 to localhost for OAuth", () => {
    expect(normalizeOAuthOrigin("http://127.0.0.1:3000")).toBe(
      "http://localhost:3000",
    );
  });

  it("builds scoped webhook URLs from API base", () => {
    const url = scopedWebhookUrl("hubspot", "ws-123");
    expect(url).toContain("/api/v1/integrations/webhooks/hubspot/ws-123/");
  });

  it("finds a connected provider for the current user", () => {
    const connections = [
      {
        id: "1",
        provider_key: "calendly",
        status: "connected",
        created_by_id: "user-a",
      },
      {
        id: "2",
        provider_key: "calendly",
        status: "connected",
        created_by_id: "user-b",
      },
    ];
    expect(
      findConnection(connections, "calendly", { userId: "user-a" })?.id,
    ).toBe("1");
  });

  it("does not match a teammate's per-user connection when userId is missing", () => {
    const connections = [
      {
        id: "1",
        provider_key: "google-calendar",
        status: "connected",
        created_by_id: "user-a",
      },
    ];
    expect(findConnection(connections, "google-calendar", {})).toBeUndefined();
    expect(
      findConnection(connections, "google-calendar", { userId: "user-b" }),
    ).toBeUndefined();
  });

  it("treats Microsoft Calendar as per-user like Google Calendar", () => {
    const connections = [
      {
        id: "1",
        provider_key: "microsoft-calendar",
        status: "connected",
        created_by_id: "user-a",
      },
    ];
    expect(findConnection(connections, "microsoft-calendar", {})).toBeUndefined();
    expect(
      findConnection(connections, "microsoft-calendar", { userId: "user-b" }),
    ).toBeUndefined();
    expect(
      findConnection(connections, "microsoft-calendar", { userId: "user-a" })?.id,
    ).toBe("1");
  });

  it("still matches workspace-wide providers without userId", () => {
    const connections = [
      {
        id: "1",
        provider_key: "hubspot",
        status: "connected",
        created_by_id: "user-a",
      },
    ];
    expect(findConnection(connections, "hubspot", {})?.id).toBe("1");
  });

  it("builds frontend OAuth redirect URIs", () => {
    const uri = frontendOAuthRedirectUri("hubspot");
    expect(uri).toContain("/auth/oauth/callback?provider=hubspot");
    expect(uri).not.toContain("/callback/?provider=");
    const googleUri = frontendOAuthRedirectUri("google-calendar");
    expect(googleUri).toContain("/auth/oauth/callback/?provider=google-calendar");
    const salesforceUri = frontendOAuthRedirectUri("salesforce");
    expect(salesforceUri).toContain("/auth/oauth/callback?provider=salesforce");
    expect(salesforceUri).not.toContain("/callback/?provider=");
    const slackUri = frontendOAuthRedirectUri("slack");
    expect(slackUri).toContain("/auth/oauth/callback?provider=slack");
    const pipedriveUri = frontendOAuthRedirectUri("pipedrive");
    expect(pipedriveUri).toContain("/auth/oauth/callback?provider=pipedrive");
    const attioUri = frontendOAuthRedirectUri("attio");
    expect(attioUri).toContain("/auth/oauth/callback?provider=attio");
    const zohoUri = frontendOAuthRedirectUri("zoho-crm");
    expect(zohoUri).toContain("/auth/oauth/callback?provider=zoho-crm");
    const msUri = frontendOAuthRedirectUri("microsoft-calendar");
    expect(msUri).toContain("/auth/oauth/callback/");
    expect(msUri).not.toContain("?provider=");
    const dynamicsUri = frontendOAuthRedirectUri("microsoft-dynamics-365");
    expect(dynamicsUri).toContain("/auth/oauth/callback/");
    expect(dynamicsUri).not.toContain("?provider=");
    const teamsUri = frontendOAuthRedirectUri("teams");
    expect(teamsUri).toContain("/api/v1/integrations/teams/callback/");
  });
});
