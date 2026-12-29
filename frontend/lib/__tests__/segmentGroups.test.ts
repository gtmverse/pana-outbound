import { MANUAL_GROUP_KEY, groupSegmentsByWebsite, websiteHost } from "../segmentGroups";

const seg = (id: string, updated: string, site = "") => ({
  id,
  name: id,
  status: "active",
  updated_at: updated,
  source_website: site,
});

describe("websiteHost", () => {
  it("normalises urls to a bare hostname", () => {
    expect(websiteHost("https://www.Acme.io/pricing")).toBe("acme.io");
    expect(websiteHost("acme.io")).toBe("acme.io");
    expect(websiteHost("")).toBe("");
    expect(websiteHost(null)).toBe("");
  });
});

describe("groupSegmentsByWebsite", () => {
  it("puts one website's segments in one folder", () => {
    const groups = groupSegmentsByWebsite([
      seg("a", "2026-12-01", "https://acme.io/"),
      seg("b", "2026-12-03", "https://www.acme.io"),
      seg("c", "2026-12-02", "acme.io"),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("acme.io");
    expect(groups[0].segments.map((s) => s.id)).toEqual(["b", "c", "a"]);
  });

  it("orders folders by latest activity and keeps hand-made segments last", () => {
    const groups = groupSegmentsByWebsite([
      seg("manual", "2026-12-09"),
      seg("old", "2026-11-01", "old.com"),
      seg("new", "2026-12-05", "new.com"),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["new.com", "old.com", MANUAL_GROUP_KEY]);
    expect(groups[2].label).toBe("Own segments");
  });
});
