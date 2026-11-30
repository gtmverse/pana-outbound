import {
  leadQuickSummaryName,
  leadQuickSummaryTagLabels,
  mergeLeadQuickSummary,
} from "@/components/leads/lead-quick-summary-sheet";

describe("lead quick summary helpers", () => {
  test("name falls back when display_name is missing", () => {
    expect(leadQuickSummaryName(null)).toBe("Lead");
    expect(
      leadQuickSummaryName({ first_name: "Andy", last_name: "Young" }),
    ).toBe("Andy Young");
    expect(leadQuickSummaryName({ email: "a@example.com" })).toBe(
      "a@example.com",
    );
  });

  test("tag labels accept objects, strings, and skip junk", () => {
    expect(
      leadQuickSummaryTagLabels([
        { tag_id: "1", title: "Hot", color: "#f00" },
        "VIP",
        null,
        { name: "Partner" },
        {},
        12,
      ]),
    ).toEqual([
      { id: "1", label: "Hot" },
      { id: "VIP", label: "VIP" },
      { id: "Partner-3", label: "Partner" },
    ]);
    expect(leadQuickSummaryTagLabels("hot")).toEqual([]);
    expect(leadQuickSummaryTagLabels(undefined)).toEqual([]);
  });

  test("merge overlays fetched detail without replacing the list snapshot on empty payloads", () => {
    const list = { id: "abc", display_name: "Andy", tags: [{ title: "Hot" }] };
    expect(mergeLeadQuickSummary(list, null).display_name).toBe("Andy");
    expect(
      mergeLeadQuickSummary(list, {
        id: "abc",
        display_name: "Andy Young",
        phone: "555",
      }).phone,
    ).toBe("555");
    expect(
      mergeLeadQuickSummary(list, { data: { display_name: "From nested" } })
        .display_name,
    ).toBe("From nested");
  });
});
