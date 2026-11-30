import type { IconType } from "react-icons";
import {
  HiOutlineChartPie,
  HiOutlineSquares2X2,
} from "react-icons/hi2";
import {
  RECORD_DETAIL_TAB_BAR,
  RECORD_DETAIL_TAB_DIVIDER,
  recordDetailTabButtonClass,
  recordDetailTabCountClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";

export type BudgetDetailTabId = "overview" | "allocations";

interface TabConfig {
  id: BudgetDetailTabId;
  label: string;
  icon: IconType;
}

const TABS: TabConfig[] = [
  { id: "overview", label: "Overview", icon: HiOutlineSquares2X2 },
  { id: "allocations", label: "Allocations", icon: HiOutlineChartPie },
];

interface BudgetDetailTabsProps {
  activeTab: BudgetDetailTabId;
  onChange: (tab: BudgetDetailTabId) => void;
  allocationCount?: number;
}

export default function BudgetDetailTabs({
  activeTab,
  onChange,
  allocationCount = 0,
}: BudgetDetailTabsProps) {
  return (
    <div className={RECORD_DETAIL_TAB_BAR}>
      <div className="flex min-h-10 items-end gap-2">
        {TABS.map((tab, index) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const count =
            tab.id === "allocations" && allocationCount > 0
              ? allocationCount
              : null;

          return (
            <div key={tab.id} className="flex items-end">
              {index === 1 ? (
                <div className={RECORD_DETAIL_TAB_DIVIDER} aria-hidden />
              ) : null}
              <button
                type="button"
                onClick={() => onChange(tab.id)}
                className={recordDetailTabButtonClass(isActive)}
              >
                <Icon
                  className={recordDetailTabIconClass(isActive)}
                  aria-hidden
                />
                <span>{tab.label}</span>
                {count !== null ? (
                  <span className={recordDetailTabCountClass(isActive)}>
                    {count}
                  </span>
                ) : null}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function budgetDetailTabLabel(tabId: BudgetDetailTabId): string {
  return TABS.find((t) => t.id === tabId)?.label ?? "Overview";
}
