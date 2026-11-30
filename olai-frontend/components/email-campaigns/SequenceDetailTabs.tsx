import type { IconType } from "react-icons";
import {
  HiOutlineChartBar,
  HiOutlineEnvelope,
  HiOutlineQueueList,
  HiOutlineUserGroup,
} from "react-icons/hi2";
import {
  RECORD_DETAIL_TAB_BAR,
  recordDetailTabButtonClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";

export type SequenceDetailTabId =
  | "mailboxes"
  | "audience"
  | "sequence"
  | "analytics";

interface TabConfig {
  id: SequenceDetailTabId;
  label: string;
  icon: IconType;
}

const TABS: TabConfig[] = [
  { id: "mailboxes", label: "Mailbox config", icon: HiOutlineEnvelope },
  { id: "audience", label: "Audience", icon: HiOutlineUserGroup },
  { id: "sequence", label: "Sequence", icon: HiOutlineQueueList },
  { id: "analytics", label: "Analytics", icon: HiOutlineChartBar },
];

interface SequenceDetailTabsProps {
  activeTab: SequenceDetailTabId;
  onChange: (tab: SequenceDetailTabId) => void;
}

export default function SequenceDetailTabs({
  activeTab,
  onChange,
}: SequenceDetailTabsProps) {
  return (
    <div className={RECORD_DETAIL_TAB_BAR}>
      <div className="flex min-h-10 items-end gap-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={recordDetailTabButtonClass(isActive)}
            >
              <Icon
                className={recordDetailTabIconClass(isActive)}
                aria-hidden
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function sequenceDetailTabLabel(tabId: SequenceDetailTabId): string {
  return TABS.find((t) => t.id === tabId)?.label ?? "Mailbox config";
}
