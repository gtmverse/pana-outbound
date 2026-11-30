import { taxonomyChoices } from "@/lib/platform/eventDirectoryOptions";
import { issuesForRow, stampRowIssues } from "@/lib/platform/sheetRowIssues";
import { canAccess } from "@/lib/platform/navAccess";

describe("directory spreadsheet helpers", () => {
  test("shows row errors and warnings for that row index", () => {
    const issues = issuesForRow(
      1,
      [{ index: 1, message: "Name is required" }, { index: 0, message: "Other" }],
      [{ index: 1, message: "Date was kept" }],
    );
    expect(issues.errors).toEqual(["Name is required"]);
    expect(issues.warnings).toEqual(["Date was kept"]);
  });

  test("keeps a message on the row id after the list is filtered", () => {
    const stamped = stampRowIssues(
      [{ index: 0, action: "update", message: "Date was kept" }],
      [],
      [{ id: "row-b" }, { id: "row-a" }],
    );
    expect(stamped[0].row_id).toBe("row-b");
    const shown = issuesForRow(0, stamped, [], "row-a");
    const kept = issuesForRow(0, stamped, [], "row-b");
    expect(shown.errors).toEqual([]);
    expect(kept.errors).toEqual(["Date was kept"]);
  });

  test("hides the research agent below editor", () => {
    expect(canAccess("viewer", "editor")).toBe(false);
    expect(canAccess("editor", "editor")).toBe(true);
    expect(canAccess("admin", "editor")).toBe(true);
  });

  test("dropdowns display labels and store canonical slugs", () => {
    const industry = taxonomyChoices("industry");
    const ai = industry.find((item) => item.label === "AI & Machine Learning");
    expect(ai.value).toBe("ai-and-machine-learning");
    const price = taxonomyChoices("price_bracket");
    expect(price.find((item) => item.label === "$500–$1500").value).toBe("500--1500");
    expect(price.find((item) => item.label === "NPD").value).toBe("not-publicly-disclosed");
    expect(taxonomyChoices("format").find((item) => item.label === "In-person").value).toBe("in-person");
    expect(taxonomyChoices("audience_segment").find((item) => item.label === "Enterprise (500+)").value).toBe(
      "enterprise-500",
    );
  });
});
