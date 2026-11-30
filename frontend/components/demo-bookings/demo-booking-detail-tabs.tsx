import type { IconType } from "react-icons";
import { FiActivity } from "react-icons/fi";
import { HiOutlineSquares2X2 } from "react-icons/hi2";
import useSWR from "swr";
import {
  RECORD_DETAIL_TAB_BAR,
  RECORD_DETAIL_TAB_DIVIDER,
  recordDetailTabButtonClass,
  recordDetailTabCountClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";
import type { DemoBookingDetailTabId } from "@/lib/demo-booking-detail-ui";
import { getDemoBookingActivityLog } from "@/lib/demoBookingsService";

interface TabConfig {
  id: DemoBookingDetailTabId;
  label: string;
  icon: IconType;
  showCount?: boolean;
}

const TABS: TabConfig[] = [
  { id: "overview", label: "Overview", icon: HiOutlineSquares2X2 },
  { id: "activity", label: "Activity", icon: FiActivity, showCount: true },
];

export default function DemoBookingDetailTabs({
  activeTab,
  onChange,
  workspaceId,
  booking,
}: {
  activeTab: DemoBookingDetailTabId;
  onChange: (tab: DemoBookingDetailTabId) => void;
  workspaceId: string;
  booking: any;
}) {
  const { data: activityData } = useSWR(
    workspaceId && booking?.id
      ? `demo-tab-activity-${workspaceId}-${booking.id}-${booking.updated_at}`
      : null,
    () => getDemoBookingActivityLog(workspaceId, booking),
  );

  const activityCount = Array.isArray(activityData) ? activityData.length : 0;

  return (
    <div className={RECORD_DETAIL_TAB_BAR}>
      <div className="flex min-h-10 items-end gap-2">
        {TABS.map((tab, index) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const count =
            tab.id === "activity" && activityCount > 0 ? activityCount : null;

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
