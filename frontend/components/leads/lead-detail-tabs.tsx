import type { IconType } from "react-icons";
import { IoIosCheckboxOutline } from "react-icons/io";
import { FiActivity } from "react-icons/fi";
import {
  HiOutlineEnvelope,
  HiOutlineSquares2X2,
  HiOutlineVideoCamera,
} from "react-icons/hi2";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { outbound } from "@/lib/outbound";

export type LeadDetailTabId = "overview" | "emails" | "tasks" | "demo" | "activity";

interface TabConfig {
  id: LeadDetailTabId;
  label: string;
  icon: IconType;
  showCount?: boolean;
}

const TABS: TabConfig[] = [
  { id: "overview", label: "Overview", icon: HiOutlineSquares2X2 },
  { id: "emails", label: "Emails", icon: HiOutlineEnvelope, showCount: true },
  { id: "activity", label: "Activity", icon: FiActivity, showCount: true },
  { id: "demo", label: "Meetings", icon: HiOutlineVideoCamera, showCount: true },
  { id: "tasks", label: "Tasks", icon: IoIosCheckboxOutline, showCount: true },
];

interface LeadDetailTabsProps {
  activeTab: LeadDetailTabId;
  onChange: (tab: LeadDetailTabId) => void;
  leadId: string;
  workspaceId: string;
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

  // Same key as the Emails tab, so opening it reuses this request.
  const { data: emailsData } = useSWR(
    workspaceId && leadId ? ["prospect-emails", workspaceId, leadId] : null,
    () => outbound.getProspectEmails(workspaceId, leadId),
    { shouldRetryOnError: false },
  );

  const counts: Record<string, number> = {
    tasks: countItems(tasksData),
    activity: countItems(activityData),
    demo: countItems(demosData),
    emails:
      emailsData?.messages?.length ||
      emailsData?.upcoming?.length ||
      (emailsData?.drafts ?? []).reduce((n, d) => n + d.emails.length, 0),
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="tablist">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        const count = tab.showCount ? counts[tab.id] ?? 0 : null;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={
              isActive
                ? "inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-3 py-1.5 text-xs font-medium text-white dark:bg-white dark:text-gray-900"
                : "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-gray-600 transition-colors hover:bg-white hover:text-gray-950 hover:shadow-sm dark:text-muted-foreground dark:hover:bg-card"
            }
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
            <span>{tab.label}</span>
            {count !== null && count > 0 ? (
              <span className={isActive ? "tabular-nums opacity-70" : "tabular-nums text-gray-400"}>{count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function leadDetailTabLabel(tabId: LeadDetailTabId): string {
  return TABS.find((t) => t.id === tabId)?.label ?? "Overview";
}
