// @ts-nocheck
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { IconType } from "react-icons";
import { ChevronDown } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type QrFilterTab = {
  value: string;
  label: string;
  icon: IconType;
  count: number;
};

const TAB_GAP_PX = 4;
const MORE_BUTTON_FALLBACK_PX = 96;

function tabSlotWidth(tabWidth: number, index: number): number {
  return (index > 0 ? TAB_GAP_PX : 0) + tabWidth;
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
    if (used + slot > availableWidth) break;
    used += slot;
    count += 1;
  }

  return Math.max(1, count);
}

function partitionFilterTabs(
  tabs: QrFilterTab[],
  activeValue: string,
  maxVisible: number,
): { visible: QrFilterTab[]; overflow: QrFilterTab[] } {
  if (maxVisible >= tabs.length) {
    return { visible: tabs, overflow: [] };
  }

  const activeIndex = tabs.findIndex((t) => t.value === activeValue);

  if (activeIndex < 0 || activeIndex < maxVisible) {
    return {
      visible: tabs.slice(0, maxVisible),
      overflow: tabs.slice(maxVisible),
    };
  }

  const visible = [...tabs.slice(0, maxVisible - 1), tabs[activeIndex]];
  const visibleValues = new Set(visible.map((t) => t.value));
  const overflow = tabs.filter((t) => !visibleValues.has(t.value));

  return { visible, overflow };
}

function useMeasuredMaxVisibleTabs(tabs: QrFilterTab[]) {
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
  }, [measure, tabs]);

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

function FilterTabButton({
  tab,
  isActive,
  onClick,
  measure,
}: {
  tab: QrFilterTab;
  isActive: boolean;
  onClick: () => void;
  measure?: boolean;
}) {
  const Icon = tab.icon;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      data-tab-measure={measure ? "" : undefined}
      onClick={onClick}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap",
        isActive
          ? "bg-gray-100 text-gray-900"
          : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
      )}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span>
        {tab.label}
        {tab.count > 0 ? ` (${tab.count})` : ""}
      </span>
    </button>
  );
}

type QrFilterTabsProps = {
  tabs: QrFilterTab[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
};

export default function QrFilterTabs({
  tabs,
  value,
  onChange,
  className,
}: QrFilterTabsProps) {
  const { containerRef, measureRef, moreMeasureRef, maxVisible } =
    useMeasuredMaxVisibleTabs(tabs);

  const { visible, overflow } = useMemo(
    () => partitionFilterTabs(tabs, value, maxVisible),
    [tabs, value, maxVisible],
  );

  const activeInOverflow = overflow.some((t) => t.value === value);
  const overflowCount = overflow.length;

  return (
    <div className={cn("relative min-w-0", className)}>
      {/* Hidden mirror for width measurement */}
      <div
        ref={measureRef}
        aria-hidden
        className="pointer-events-none absolute -left-[9999px] top-0 flex items-center gap-1 opacity-0"
      >
        {tabs.map((tab) => (
          <FilterTabButton
            key={tab.value}
            tab={tab}
            isActive={false}
            onClick={() => {}}
            measure
          />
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
        className="flex min-w-0 items-center gap-1 overflow-hidden"
        role="tablist"
        aria-label="QR code types"
      >
        {visible.map((tab) => (
          <FilterTabButton
            key={tab.value}
            tab={tab}
            isActive={value === tab.value}
            onClick={() => onChange(tab.value)}
          />
        ))}

        {overflow.length > 0 ? (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap",
                  activeInOverflow
                    ? "bg-gray-100 text-gray-900"
                    : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
                )}
              >
                <span>
                  {activeInOverflow
                    ? overflow.find((t) => t.value === value)?.label ?? "More"
                    : `+${overflowCount} more`}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[10rem]">
              {overflow.map((tab) => {
                const Icon = tab.icon;
                const isActive = value === tab.value;
                return (
                  <DropdownMenuItem
                    key={tab.value}
                    className={cn(
                      "cursor-pointer gap-2 text-sm",
                      isActive && "bg-gray-50 font-medium",
                    )}
                    onClick={() => onChange(tab.value)}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-gray-500" aria-hidden />
                    <span>
                      {tab.label}
                      {tab.count > 0 ? ` (${tab.count})` : ""}
                    </span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  );
}
