import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { IconType } from "react-icons";
import { FiActivity } from "react-icons/fi";
import { IoIosCheckboxOutline } from "react-icons/io";
import { GrAnnounce } from "react-icons/gr";
import {
  HiOutlineCurrencyDollar,
  HiOutlineFolder,
  HiOutlineSignal,
  HiOutlineSquares2X2,
  HiOutlineUserGroup,
  HiOutlineQrCode,
  HiOutlineBuildingStorefront,
} from "react-icons/hi2";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { RECORD_HEADER_BAR } from "@/lib/record-detail-ui";

export type EventDetailTabId =
  | "overview"
  | "pre-event-signals"
  | "leads"
  | "expenses"
  | "tasks"
  | "assets"
  | "activations"
  | "activity"
  | "landing"
  | "qr";

interface TabConfig {
  id: EventDetailTabId;
  label: string;
  icon: IconType;
}

const TABS: TabConfig[] = [
  { id: "overview", label: "Overview", icon: HiOutlineSquares2X2 },
  {
    id: "pre-event-signals",
    label: "Pre-event signals",
    icon: HiOutlineSignal,
  },
  { id: "leads", label: "Leads", icon: HiOutlineUserGroup },
  { id: "expenses", label: "Expenses", icon: HiOutlineCurrencyDollar },
  { id: "activations", label: "Activities", icon: HiOutlineBuildingStorefront },
  { id: "tasks", label: "Tasks", icon: IoIosCheckboxOutline },
  { id: "assets", label: "Assets", icon: HiOutlineFolder },
  { id: "qr", label: "QR code", icon: HiOutlineQrCode },
  { id: "activity", label: "Log", icon: FiActivity },
  { id: "landing", label: "Campaign hub", icon: GrAnnounce },
];

const TAB_GAP_PX = 8;
const TAB_DIVIDER_PX = 21;
const MORE_BUTTON_FALLBACK_PX = 108;

interface EventDetailTabsProps {
  activeTab: EventDetailTabId;
  onChange: (tab: EventDetailTabId) => void;
  visibleTabIds?: EventDetailTabId[];
}

function filterTabs(
  tabs: TabConfig[],
  visibleTabIds?: EventDetailTabId[],
): TabConfig[] {
  if (!visibleTabIds?.length) return tabs;
  const allowed = new Set(visibleTabIds);
  return tabs.filter((tab) => allowed.has(tab.id));
}

function tabSlotWidth(tabWidth: number, index: number): number {
  const gap = index > 0 ? TAB_GAP_PX : 0;
  const divider = index === 1 ? TAB_DIVIDER_PX : 0;
  return gap + divider + tabWidth;
}

function countTabsThatFit(tabWidths: number[], availableWidth: number): number {
  let used = 0;
  let count = 0;

  for (let i = 0; i < tabWidths.length; i += 1) {
    const slot = tabSlotWidth(tabWidths[i], i);
    if (count === 0) {
      used = slot;
      count = 1;
      continue;
    }
    if (used + slot > availableWidth) {
      break;
    }
    used += slot;
    count += 1;
  }

  return Math.max(1, count);
}

export function partitionTabs(
  tabs: TabConfig[],
  activeTab: EventDetailTabId,
  maxVisible: number,
): { visible: TabConfig[]; overflow: TabConfig[] } {
  if (maxVisible >= tabs.length) {
    return { visible: tabs, overflow: [] };
  }

  const activeIndex = tabs.findIndex((t) => t.id === activeTab);

  if (activeIndex < maxVisible) {
    return {
      visible: tabs.slice(0, maxVisible),
      overflow: tabs.slice(maxVisible),
    };
  }

  const visible = [...tabs.slice(0, maxVisible - 1), tabs[activeIndex]];
  const visibleIds = new Set(visible.map((t) => t.id));
  const overflow = tabs.filter((t) => !visibleIds.has(t.id));

  return { visible, overflow };
}

function useMeasuredMaxVisibleTabs(tabs: TabConfig[]): number {
  const { state: sidebarState } = useSidebar();
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreMeasureRef = useRef<HTMLButtonElement>(null);
  const [maxVisible, setMaxVisible] = useState(tabs.length);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const measureEl = measureRef.current;
    if (!container || !measureEl) return;

    const tabNodes = measureEl.querySelectorAll<HTMLElement>("[data-tab-measure]");
    const tabWidths = Array.from(tabNodes).map(
      (node) => node.getBoundingClientRect().width,
    );
    if (!tabWidths.length) return;

    const moreButtonWidth =
      moreMeasureRef.current?.getBoundingClientRect().width ||
      MORE_BUTTON_FALLBACK_PX;
    const containerWidth = container.clientWidth;

    let used = 0;
    for (let i = 0; i < tabWidths.length; i += 1) {
      used += tabSlotWidth(tabWidths[i], i);
    }

    if (used <= containerWidth) {
      setMaxVisible(tabs.length);
      return;
    }

    const fitCount = countTabsThatFit(
      tabWidths,
      Math.max(containerWidth - moreButtonWidth, 0),
    );
    setMaxVisible(Math.min(fitCount, tabs.length - 1));
  }, [tabs.length]);

  useLayoutEffect(() => {
    measure();
  }, [measure, sidebarState]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => measure());
    observer.observe(container);
    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  return { containerRef, measureRef, moreMeasureRef, maxVisible };
}

function TabButton({
  tab,
  isActive,
  onClick,
  className,
  measure,
}: {
  tab: TabConfig;
  isActive: boolean;
  onClick: () => void;
  className?: string;
  measure?: boolean;
}) {
  const Icon = tab.icon;

  return (
    <button
      type="button"
      data-tab-measure={measure ? "" : undefined}
      onClick={onClick}
      className={cn(
        "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap",
        isActive
          ? "bg-primary/10 text-primary"
          : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
        className,
      )}
    >
      <Icon
        className={cn(
          "h-4 w-4 shrink-0",
          isActive ? "text-primary" : "text-gray-500",
        )}
        aria-hidden
      />
      <span>{tab.label}</span>
    </button>
  );
}

export default function EventDetailTabs({
  activeTab,
  onChange,
  visibleTabIds,
}: EventDetailTabsProps) {
  const tabs = useMemo(
    () => filterTabs(TABS, visibleTabIds),
    [visibleTabIds],
  );
  const { containerRef, measureRef, moreMeasureRef, maxVisible } =
    useMeasuredMaxVisibleTabs(tabs);
  const { visible, overflow } = useMemo(
    () => partitionTabs(tabs, activeTab, maxVisible),
    [tabs, activeTab, maxVisible],
  );

  const activeInOverflow = overflow.some((t) => t.id === activeTab);

  return (
    <div
      className={cn(
        RECORD_HEADER_BAR,
        "relative items-end bg-white px-3 pb-2 pt-[7px]",
      )}
    >
      {/* Off-screen measurement mirror — reflects real tab widths in this layout */}
      <div
        ref={measureRef}
        aria-hidden
        className="pointer-events-none absolute -left-[9999px] top-0 flex items-end gap-2 opacity-0"
      >
        {tabs.map((tab, index) => (
          <div key={tab.id} className="flex shrink-0 items-end">
            {index === 1 ? (
              <div
                className="mx-2.5 mb-2 h-5 w-px shrink-0 bg-record-detail-border"
                aria-hidden
              />
            ) : null}
            <TabButton tab={tab} isActive={false} onClick={() => {}} measure />
          </div>
        ))}
        <button
          ref={moreMeasureRef}
          type="button"
          tabIndex={-1}
          className="flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap"
        >
          <span>{`+${Math.max(tabs.length - 1, 1)} more`}</span>
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
        </button>
      </div>

      <div
        ref={containerRef}
        className="flex min-h-0 min-w-0 flex-1 items-end gap-2 overflow-hidden"
      >
        {visible.map((tab, index) => (
          <div key={tab.id} className="flex shrink-0 items-end">
            {index === 1 ? (
              <div
                className="mx-2.5 mb-2 h-5 w-px shrink-0 bg-record-detail-border"
                aria-hidden
              />
            ) : null}
            <TabButton
              tab={tab}
              isActive={activeTab === tab.id}
              onClick={() => onChange(tab.id)}
            />
          </div>
        ))}

        {overflow.length > 0 ? (
          <div className="flex shrink-0 items-end">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap",
                    activeInOverflow
                      ? "bg-primary/10 text-primary"
                      : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
                  )}
                >
                  <span>{`+${overflow.length} more`}</span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0",
                      activeInOverflow ? "text-primary" : "text-gray-500",
                    )}
                    aria-hidden
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-[11rem]">
                {overflow.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;

                  return (
                    <DropdownMenuItem
                      key={tab.id}
                      onClick={() => onChange(tab.id)}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 px-2.5 py-2",
                        isActive && "bg-primary/10",
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          isActive ? "text-primary" : "text-gray-500",
                        )}
                        aria-hidden
                      />
                      <span
                        className={cn(
                          "flex-1 text-sm font-medium",
                          isActive ? "text-primary" : "text-gray-900",
                        )}
                      >
                        {tab.label}
                      </span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function eventDetailTabLabel(tabId: EventDetailTabId): string {
  return TABS.find((t) => t.id === tabId)?.label ?? "Overview";
}
