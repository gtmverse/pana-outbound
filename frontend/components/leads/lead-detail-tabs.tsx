import type { IconType } from "react-icons";
import { IoIosCheckboxOutline } from "react-icons/io";
import { FiActivity } from "react-icons/fi";
import {
  HiOutlineFolder,
  HiOutlineIdentification,
  HiOutlineSquares2X2,
  HiOutlineVideoCamera,
} from "react-icons/hi2";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import {
  RECORD_DETAIL_TAB_BAR,
  RECORD_DETAIL_TAB_DIVIDER,
  recordDetailTabButtonClass,
  recordDetailTabCountClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";

export type LeadDetailTabId = "overview" | "pass" | "tasks" | "demo" | "assets" | "activity";

interface TabConfig {
  id: LeadDetailTabId;
  label: string;
  icon: IconType;
  showCount?: boolean;
}

const TABS: TabConfig[] = [
  { id: "overview", label: "Overview", icon: HiOutlineSquares2X2 },
  { id: "pass", label: "Pass", icon: HiOutlineIdentification },
  { id: "tasks", label: "Tasks", icon: IoIosCheckboxOutline, showCount: true },
  { id: "demo", label: "Demo", icon: HiOutlineVideoCamera, showCount: true },
  { id: "assets", label: "Assets", icon: HiOutlineFolder, showCount: true },
  { id: "activity", label: "Activity", icon: FiActivity, showCount: true },
];

interface LeadDetailTabsProps {
  activeTab: LeadDetailTabId;
  onChange: (tab: LeadDetailTabId) => void;
  leadId: string;
  workspaceId: string;
  hasAttendeePass?: boolean;
  individualPlan?: boolean;
}

function countItems(data: unknown): number {
  if (Array.isArray(data)) return data.length;
  if (data && typeof data === "object" && "results" in data) {
    const results = (data as { results?: unknown }).results;
    return Array.isArray(results) ? results.length : 0;
  }
  return 0;
}

export default function LeadDetailTabs({
  activeTab,
  onChange,
  leadId,
  workspaceId,
  hasAttendeePass = false,
  individualPlan = false,
}: LeadDetailTabsProps) {
  const { data: tasksData } = useSWR(
    workspaceId && leadId ? `lead-tab-tasks-${workspaceId}-${leadId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/leads/${leadId}/tasks/`),
  );

  const { data: activityData } = useSWR(
    workspaceId && leadId ? `lead-tab-activity-${workspaceId}-${leadId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/leads/${leadId}/activity-log/`),
  );

  const { data: demosData } = useSWR(
    workspaceId && leadId
      ? `lead-tab-demos-${workspaceId}-${leadId}`
      : null,
    () =>
      apiClient.get("/v1/demo-bookings/", {
        params: { lead_id: leadId, workspace_id: workspaceId },
      }),
  );

  const { data: assetsData } = useSWR(
    workspaceId && leadId ? `lead-tab-assets-${workspaceId}-${leadId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/attachments/`, {
        params: { module: "lead", module_id: leadId },
      }),
  );

  const counts: Record<string, number> = {
    tasks: countItems(tasksData),
    activity: countItems(activityData),
    demo: countItems(demosData),
    assets: countItems(assetsData),
  };

  return (
    <div className={RECORD_DETAIL_TAB_BAR}>
      <div className="flex min-h-10 items-end gap-2">
      {TABS.filter((tab) => tab.id !== "pass" || hasAttendeePass)
        .filter((tab) => !(individualPlan && tab.id === "tasks"))
        .map((tab) =>
          individualPlan && tab.id === "demo" ? { ...tab, label: "Meetings" } : tab,
        )
        .map((tab, index) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        const count = tab.showCount ? counts[tab.id] ?? 0 : null;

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

export function leadDetailTabLabel(tabId: LeadDetailTabId): string {
  return TABS.find((t) => t.id === tabId)?.label ?? "Overview";
}
