import type { IconType } from "react-icons";
import {
  HiOutlineChartBar,
  HiOutlineClipboardDocumentCheck,
  HiOutlineEnvelope,
  HiOutlinePencilSquare,
  HiOutlineUserGroup,
} from "react-icons/hi2";
import {
  RECORD_DETAIL_TAB_BAR,
  recordDetailTabButtonClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";

export type BroadcastDetailTabId =
  | "mailboxes"
  | "audience"
  | "compose"
  | "review"
  | "analytics";

interface TabConfig {
  id: BroadcastDetailTabId;
  label: string;
  icon: IconType;
}

const TABS: TabConfig[] = [
  { id: "mailboxes", label: "Mailbox config", icon: HiOutlineEnvelope },
  { id: "audience", label: "Audience", icon: HiOutlineUserGroup },
  { id: "compose", label: "Compose", icon: HiOutlinePencilSquare },
  { id: "review", label: "Review & send", icon: HiOutlineClipboardDocumentCheck },
  { id: "analytics", label: "Analytics", icon: HiOutlineChartBar },
];

interface BroadcastDetailTabsProps {
  activeTab: BroadcastDetailTabId;
  onChange: (tab: BroadcastDetailTabId) => void;
}

export default function BroadcastDetailTabs({
  activeTab,
  onChange,
}: BroadcastDetailTabsProps) {
  return (
    <div className={RECORD_DETAIL_TAB_BAR}>
      <div className="flex min-h-10 items-end gap-2 overflow-x-auto">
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
              <span className="whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function broadcastDetailTabLabel(tabId: BroadcastDetailTabId): string {
  return TABS.find((t) => t.id === tabId)?.label ?? "Mailbox config";
}
