import {
  closeSettings,
  normalizeSettingsSection,
  openSettings,
  parseSettingsHref,
  rememberAppPath,
  settingsCleanUrl,
  settingsRouteToModalUrl,
  settingsSectionFromPath,
} from "@/lib/settingsModal";

const WS = "7b1293d4-f3f7-498f-bd47-52d1f509aadc";

function fakeRouter(pathname: string, query: Record<string, string>) {
  return { pathname, query, push: jest.fn(() => Promise.resolve(true)) } as any;
}

beforeEach(() => sessionStorage.clear());

describe("sections", () => {
  it("maps routes to sections", () => {
    expect(settingsSectionFromPath(`/w/${WS}/settings`)).toBe("agent");
    expect(settingsSectionFromPath(`/w/${WS}/settings/team?tab=roles`)).toBe("team");
    expect(settingsSectionFromPath(`/w/${WS}/settings/integrations/chili-piper`)).toBe("integrations/chili-piper");
    expect(settingsSectionFromPath("/settings/plans")).toBe("plans");
  });

  it("sends old aliases to their current section", () => {
    expect(normalizeSettingsSection("billing")).toBe("plans");
    expect(normalizeSettingsSection("index")).toBe("agent");
    expect(normalizeSettingsSection("")).toBe("agent");
  });

  it("parses settings links and ignores the rest", () => {
    expect(parseSettingsHref(`/w/${WS}/settings/integrations?tab=mcp`)).toEqual({
      workspaceId: WS,
      section: "integrations",
      query: { tab: "mcp" },
    });
    expect(parseSettingsHref(`/w/${WS}/leads`)).toBeNull();
    expect(parseSettingsHref("https://example.com/w/x/settings/agent")).toBeNull();
  });
});

describe("open and close", () => {
  it("opens over the current page and restores its query on close", async () => {
    const router = fakeRouter("/w/[workspaceId]/leads", { workspaceId: WS, status: "new" });
    await openSettings(router, "integrations");
    expect(router.push).toHaveBeenCalledWith(
      { pathname: "/w/[workspaceId]/leads", query: { workspaceId: WS, status: "new", settings: "integrations" } },
      undefined,
      { shallow: true, scroll: false },
    );

    // The integrations page added its own param (an OAuth result) while open.
    router.query = { workspaceId: WS, status: "new", settings: "integrations", mailbox: "connected" };
    expect(settingsCleanUrl(router, `/w/${WS}/settings/integrations`)).toEqual({
      pathname: "/w/[workspaceId]/leads",
      query: { workspaceId: WS, status: "new", settings: "integrations" },
    });

    await closeSettings(router);
    expect(router.push).toHaveBeenLastCalledWith(
      { pathname: "/w/[workspaceId]/leads", query: { workspaceId: WS, status: "new" } },
      undefined,
      { shallow: true, scroll: false },
    );
  });

  it("outside the popup, cleaning a settings page's URL keeps the route", () => {
    const router = fakeRouter("/w/[workspaceId]/settings/integrations", { workspaceId: WS, mailbox: "connected" });
    expect(settingsCleanUrl(router, `/w/${WS}/settings/integrations`)).toBe(`/w/${WS}/settings/integrations`);
  });
});

describe("direct settings URLs", () => {
  it("reopen over the last app page, keeping their own query", () => {
    rememberAppPath(`/w/${WS}/replies?filter=hot&settings=agent`);
    expect(
      settingsRouteToModalUrl(WS, "integrations", { workspaceId: WS, mailbox: "connected" }),
    ).toBe(`/w/${WS}/replies?filter=hot&mailbox=connected&settings=integrations`);
  });

  it("fall back to home when the last page was in another workspace", () => {
    rememberAppPath("/w/other-ws/leads");
    expect(settingsRouteToModalUrl(WS, "billing", { workspaceId: WS })).toBe(`/w/${WS}/home?settings=plans`);
  });

  it("never remember a settings route as the background", () => {
    rememberAppPath(`/w/${WS}/settings/team`);
    expect(settingsRouteToModalUrl(WS, "team", {})).toBe(`/w/${WS}/home?settings=team`);
  });
});
