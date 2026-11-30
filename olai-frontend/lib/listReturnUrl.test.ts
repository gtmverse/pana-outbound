import {
  getListReturnUrl,
  isListReturnAsPath,
  listReturnAsPathToRouterTarget,
  resolveListReturnUrl,
  saveListReturnUrl,
} from "./listReturnUrl";

describe("listReturnUrl", () => {
  const workspaceId = "11111111-1111-1111-1111-111111111111";
  const listPath = "/leads";
  const key = `list-return:${workspaceId}:${listPath}`;

  beforeEach(() => {
    sessionStorage.clear();
  });

  it("validates asPath for the workspace list", () => {
    expect(
      isListReturnAsPath(
        `/events/${workspaceId}/leads?page=3`,
        workspaceId,
        listPath,
      ),
    ).toBe(true);
    expect(
      isListReturnAsPath(
        `/events/${workspaceId}/leads/abc`,
        workspaceId,
        listPath,
      ),
    ).toBe(false);
    expect(
      isListReturnAsPath(`/events/other/leads?page=2`, workspaceId, listPath),
    ).toBe(false);
  });

  it("saves and restores list return urls", () => {
    const asPath = `/events/${workspaceId}/leads?page=4&search=acme`;
    saveListReturnUrl(workspaceId, listPath, asPath);
    expect(sessionStorage.getItem(key)).toBe(asPath);
    expect(getListReturnUrl(workspaceId, listPath)).toBe(asPath);
    expect(resolveListReturnUrl(workspaceId, listPath)).toBe(asPath);
  });

  it("falls back to clean list path when nothing saved", () => {
    expect(resolveListReturnUrl(workspaceId, listPath)).toBe(
      `/events/${workspaceId}/leads`,
    );
  });

  it("builds router target with query params", () => {
    const target = listReturnAsPathToRouterTarget(
      `/events/${workspaceId}/leads?page=3&status=qualified`,
      "/events/[workspaceId]/leads",
      workspaceId,
      listPath,
    );
    expect(target).toEqual({
      pathname: "/events/[workspaceId]/leads",
      query: {
        workspaceId,
        page: "3",
        status: "qualified",
      },
    });
  });
});
