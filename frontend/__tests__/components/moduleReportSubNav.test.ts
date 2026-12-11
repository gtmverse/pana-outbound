import { HiOutlineChartBarSquare } from "react-icons/hi2";
import {
  getModuleReportTabConfig,
  isModuleReportTabActive,
  type ModuleReportSegment,
  type ModuleReportTab,
} from "@/components/reports/module-report-sub-nav";

const TABS: ModuleReportTab[] = [
  { id: "list", label: "Prospects", icon: HiOutlineChartBarSquare },
  { id: "reports", label: "Reports", icon: HiOutlineChartBarSquare, segment: "reports" },
  { id: "tasks", label: "My Tasks", icon: HiOutlineChartBarSquare, segment: "tasks" },
  { id: "sibling", label: "Sibling", icon: HiOutlineChartBarSquare, path: "/leads" },
];

function activeLabels(segment: ModuleReportSegment) {
  return TABS.filter((tab) => isModuleReportTabActive(tab, segment)).map((t) => t.label);
}

describe("isModuleReportTabActive", () => {
  it("marks exactly one tab active per segment", () => {
    expect(activeLabels("list")).toEqual(["Prospects"]);
    expect(activeLabels("reports")).toEqual(["Reports"]);
    expect(activeLabels("tasks")).toEqual(["My Tasks"]);
  });

  it("never marks sibling-page links active", () => {
    const sibling = TABS.find((t) => t.path)!;
    expect(isModuleReportTabActive(sibling, "list")).toBe(false);
  });
});

describe("getModuleReportTabConfig", () => {
  it("has no Events-era expense or budget tabs", () => {
    expect(getModuleReportTabConfig("/w/[workspaceId]/expenses")).toBeNull();
    expect(getModuleReportTabConfig("/w/[workspaceId]/expenses/budgets")).toBeNull();
  });
});
