import { useEffect, useMemo, useRef } from "react";
import type { IconType } from "react-icons";
import { FiActivity } from "react-icons/fi";
import { GrAnnounce } from "react-icons/gr";
import {
  HiOutlineSignal,
  HiOutlineSquares2X2,
  HiOutlineUsers,
  HiOutlineClipboardDocumentList,
  HiOutlineRectangleStack,
} from "react-icons/hi2";
import { cn } from "@/lib/utils";
import { RECORD_HEADER_BAR } from "@/lib/record-detail-ui";

export type EventDetailTabId =
  | "overview"
  | "pre-event-signals"
  | "prospects"
  | "leads"
  | "expenses"
  | "tasks"
  | "assets"
  | "activations"
  | "activity"
  | "landing"
  | "qr"
  | "attendees"
  | "check-in"
  | "registration"
  | "exhibitors"
  | "tickets";

type EventDetailGroupId =
  | "overview"
  | "people"
  | "prospecting"
  | "registration"
  | "marketing"
  | "planning"
  | "log";

interface SubTabConfig {
  id: EventDetailTabId;
  /** Shown in the sub-tab row. */
  label: string;
  /** Shown in the page header, where there is no group context. */
  fullLabel?: string;
}

interface GroupConfig {
  id: EventDetailGroupId;
  label: string;
  icon: IconType;
  tabs: SubTabConfig[];
}

/**
 * Event screens grouped by the job they serve. Each screen keeps its own
 * `?tab=` id, so links into a specific screen keep working.
 */
const GROUPS: GroupConfig[] = [
  {
    id: "overview",
    label: "Overview",
    icon: HiOutlineSquares2X2,
    tabs: [{ id: "overview", label: "Overview" }],
  },
  {
    id: "prospecting",
    label: "Prospecting",
    icon: HiOutlineSignal,
    tabs: [
      { id: "prospects", label: "Prospects" },
      { id: "pre-event-signals", label: "Signals", fullLabel: "Pre-event signals" },
    ],
  },
  {
    id: "people",
    label: "People",
    icon: HiOutlineUsers,
    tabs: [
      { id: "attendees", label: "Attendees" },
      { id: "leads", label: "Leads" },
    ],
  },
  {
    id: "registration",
    label: "Registration",
    icon: HiOutlineClipboardDocumentList,
    tabs: [
      { id: "registration", label: "Form & settings", fullLabel: "Registration" },
      { id: "tickets", label: "Tickets" },
      { id: "exhibitors", label: "Exhibitors" },
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    icon: GrAnnounce,
    tabs: [
      { id: "landing", label: "Campaign hub" },
      { id: "qr", label: "QR codes", fullLabel: "QR code" },
    ],
  },
  {
    id: "planning",
    label: "Planning",
    icon: HiOutlineRectangleStack,
    tabs: [
      { id: "tasks", label: "Tasks" },
      { id: "activations", label: "Activities" },
      { id: "expenses", label: "Expenses" },
      { id: "assets", label: "Assets" },
    ],
  },
  {
    id: "log",
    label: "Log",
    icon: FiActivity,
    tabs: [{ id: "activity", label: "Log" }],
  },
];

interface EventDetailTabsProps {
  activeTab: EventDetailTabId;
  onChange: (tab: EventDetailTabId) => void;
  visibleTabIds?: EventDetailTabId[];
}

function visibleGroups(visibleTabIds?: EventDetailTabId[]): GroupConfig[] {
  if (!visibleTabIds?.length) return GROUPS;
  const allowed = new Set(visibleTabIds);
  return GROUPS.map((group) => ({
    ...group,
    tabs: group.tabs.filter((tab) => allowed.has(tab.id)),
  })).filter((group) => group.tabs.length > 0);
}

/** A group holding a single screen is labelled by that screen (e.g. "Leads"). */
function groupLabel(group: GroupConfig): string {
  if (
    group.tabs.length !== 1 ||
    group.id === "overview" ||
    group.id === "prospecting" ||
    group.id === "log"
  ) {
    return group.label;
  }
  const only = group.tabs[0];
  return only.fullLabel ?? only.label;
}

function GroupButton({
  group,
  isActive,
  onClick,
}: {
  group: GroupConfig;
  isActive: boolean;
  onClick: () => void;
}) {
  const Icon = group.icon;

  return (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      onClick={onClick}
      className={cn(
        "group flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap",
        isActive
          ? "bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary font-semibold shadow-xs"
          : "text-gray-600 hover:bg-gray-100/70 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-accent/60 dark:hover:text-white",
      )}
    >
      <Icon
        className={cn(
          "h-4 w-4 shrink-0 transition-colors",
          isActive
            ? "text-primary dark:text-primary"
            : "text-gray-500 dark:text-gray-400 group-hover:text-gray-700 dark:group-hover:text-gray-200",
        )}
        aria-hidden
      />
      <span>{groupLabel(group)}</span>
      {group.tabs.length > 1 ? (
        <span
          className={cn(
            "rounded-full px-1.5 text-[11px] font-semibold leading-[18px] tabular-nums",
            isActive
              ? "bg-primary/15 text-primary"
              : "bg-gray-100 text-gray-500 dark:bg-accent dark:text-gray-400",
          )}
          aria-hidden
        >
          {group.tabs.length}
        </span>
      ) : null}
    </button>
  );
}

export default function EventDetailTabs({
  activeTab,
  onChange,
  visibleTabIds,
}: EventDetailTabsProps) {
  const groups = useMemo(() => visibleGroups(visibleTabIds), [visibleTabIds]);
  const activeGroup =
    groups.find((g) => g.tabs.some((t) => t.id === activeTab)) ?? groups[0];

  // Reopening a group lands on the screen last used in it.
  const lastTabByGroup = useRef<Partial<Record<EventDetailGroupId, EventDetailTabId>>>({});
  useEffect(() => {
    if (activeGroup) lastTabByGroup.current[activeGroup.id] = activeTab;
  }, [activeGroup, activeTab]);

  const openGroup = (group: GroupConfig) => {
    if (group.id === activeGroup?.id) return;
    const remembered = lastTabByGroup.current[group.id];
    const target =
      remembered && group.tabs.some((t) => t.id === remembered)
        ? remembered
        : group.tabs[0].id;
    onChange(target);
  };

  const mainGroups = groups.filter((g) => g.id !== "log");
  const logGroup = groups.find((g) => g.id === "log");
  const showSubTabs = !!activeGroup && activeGroup.tabs.length > 1;

  return (
    <div className="shrink-0">
      <div
        role="tablist"
        aria-label="Event sections"
        className={cn(
          RECORD_HEADER_BAR,
          "items-end gap-2 overflow-x-auto bg-white px-3 pb-2 pt-[7px] [scrollbar-width:none] dark:bg-card [&::-webkit-scrollbar]:hidden",
        )}
      >
        {mainGroups.map((group, index) => (
          <div key={group.id} className="flex shrink-0 items-end">
            {index === 1 ? (
              <div
                className="mx-2.5 mb-2 h-5 w-px shrink-0 bg-record-detail-border dark:bg-border"
                aria-hidden
              />
            ) : null}
            <GroupButton
              group={group}
              isActive={activeGroup?.id === group.id}
              onClick={() => openGroup(group)}
            />
          </div>
        ))}

        {logGroup ? (
          <div className="ml-auto flex shrink-0 items-end pl-2">
            <GroupButton
              group={logGroup}
              isActive={activeGroup?.id === "log"}
              onClick={() => openGroup(logGroup)}
            />
          </div>
        ) : null}
      </div>

      {showSubTabs ? (
        <div className="flex border-b border-record-detail-border bg-white px-4 py-2 dark:border-border dark:bg-card">
          <div
            role="tablist"
            aria-label={activeGroup.label}
            className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg bg-gray-100/80 p-0.5 [scrollbar-width:none] dark:bg-accent/50 [&::-webkit-scrollbar]:hidden"
          >
            {activeGroup.tabs.map((tab) => {
              const isActive = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onChange(tab.id)}
                  className={cn(
                    "shrink-0 rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors",
                    isActive
                      ? "bg-white text-gray-900 shadow-xs dark:bg-card dark:text-white"
                      : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function eventDetailTabLabel(tabId: EventDetailTabId): string {
  for (const group of GROUPS) {
    const tab = group.tabs.find((t) => t.id === tabId);
    if (tab) return tab.fullLabel ?? tab.label;
  }
  return "Overview";
}
