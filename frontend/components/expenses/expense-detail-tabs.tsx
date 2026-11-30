import type { IconType } from "react-icons";
import { FiActivity } from "react-icons/fi";
import {
  HiOutlineDocumentText,
  HiOutlineSquares2X2,
} from "react-icons/hi2";
import useSWR from "swr";
import expenseService from "@/lib/expenseService";
import {
  RECORD_DETAIL_TAB_BAR,
  RECORD_DETAIL_TAB_DIVIDER,
  recordDetailTabButtonClass,
  recordDetailTabCountClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";

export type ExpenseDetailTabId = "overview" | "invoices" | "activity";

interface TabConfig {
  id: ExpenseDetailTabId;
  label: string;
  icon: IconType;
  showCount?: boolean;
}

const TABS: TabConfig[] = [
  { id: "overview", label: "Overview", icon: HiOutlineSquares2X2 },
  {
    id: "invoices",
    label: "Invoices",
    icon: HiOutlineDocumentText,
    showCount: true,
  },
  { id: "activity", label: "Activity", icon: FiActivity, showCount: true },
];

interface ExpenseDetailTabsProps {
  activeTab: ExpenseDetailTabId;
  onChange: (tab: ExpenseDetailTabId) => void;
  expenseId: string;
  workspaceId: string;
  invoiceCount?: number;
}

export default function ExpenseDetailTabs({
  activeTab,
  onChange,
  expenseId,
  workspaceId,
  invoiceCount = 0,
}: ExpenseDetailTabsProps) {
  const { data: activityData } = useSWR(
    workspaceId && expenseId
      ? `expense-tab-activity-${workspaceId}-${expenseId}`
      : null,
    () => expenseService.getActivityLog(workspaceId, expenseId),
  );

  const activityCount = Array.isArray(activityData) ? activityData.length : 0;

  const counts: Record<string, number> = {
    invoices: invoiceCount,
    activity: activityCount,
  };

  return (
    <div className={RECORD_DETAIL_TAB_BAR}>
      <div className="flex min-h-10 items-end gap-2">
        {TABS.map((tab, index) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const count = tab.showCount ? (counts[tab.id] ?? 0) : null;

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
                {count !== null && count > 0 ? (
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

export function expenseDetailTabLabel(tabId: ExpenseDetailTabId): string {
  return TABS.find((t) => t.id === tabId)?.label ?? "Overview";
}
