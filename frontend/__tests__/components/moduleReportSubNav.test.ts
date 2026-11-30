import {
  EXPENSES_REPORT_TABS,
  LEADS_REPORT_TABS,
  isModuleReportTabActive,
  type ModuleReportSegment,
} from "@/components/reports/module-report-sub-nav";

function activeLabels(tabs: typeof LEADS_REPORT_TABS, segment: ModuleReportSegment) {
  return tabs.filter((tab) => isModuleReportTabActive(tab, segment)).map((t) => t.label);
}

describe("isModuleReportTabActive", () => {
  it("marks exactly one Contacts tab active per segment", () => {
    expect(activeLabels(LEADS_REPORT_TABS, "list")).toEqual(["Contacts"]);
    expect(activeLabels(LEADS_REPORT_TABS, "reports")).toEqual(["Reports"]);
    expect(activeLabels(LEADS_REPORT_TABS, "tasks")).toEqual(["My Tasks"]);
  });

  it("never marks sibling-page links active", () => {
    expect(activeLabels(EXPENSES_REPORT_TABS, "list")).toEqual(["Expenses"]);
    expect(activeLabels(EXPENSES_REPORT_TABS, "reports")).toEqual(["Reports"]);
  });
});
