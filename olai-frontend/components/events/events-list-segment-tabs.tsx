import type { IconType } from "react-icons";
import {
  HiOutlineCalendarDays,
  HiOutlineChartBarSquare,
  HiOutlineCheckCircle,
  HiOutlineQueueList,
} from "react-icons/hi2";
import { useRouter } from "next/router";
import { cn } from "@/lib/utils";
import { mergeShallowQuery } from "@/lib/workspacePath";

export type EventsListSegment = "all" | "active" | "completed" | "reports";

const SEGMENTS: {
  id: EventsListSegment;
  label: string;
  icon: IconType;
}[] = [
  { id: "all", label: "All events", icon: HiOutlineQueueList },
  { id: "active", label: "Active & upcoming", icon: HiOutlineCalendarDays },
  { id: "completed", label: "Completed", icon: HiOutlineCheckCircle },
  { id: "reports", label: "Reports", icon: HiOutlineChartBarSquare },
];

interface EventsListSegmentTabsProps {
  segment: EventsListSegment;
  onChange: (segment: EventsListSegment) => void;
  showReports?: boolean;
  /** Compact text-only tabs for the layout header (matches Expenses). */
  variant?: "default" | "header";
  className?: string;
}

export default function EventsListSegmentTabs({
  segment,
  onChange,
  showReports = true,
  variant = "default",
  className,
}: EventsListSegmentTabsProps) {
  const segments = showReports
    ? SEGMENTS
    : SEGMENTS.filter((tab) => tab.id !== "reports");
  const isHeader = variant === "header";

  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-0.5",
        className,
      )}
      role="tablist"
      aria-label="Events"
    >
      {segments.map((tab) => {
        const Icon = tab.icon;
        const isActive = segment === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cn(
              "rounded-md text-sm font-medium transition-colors whitespace-nowrap",
              isHeader
                ? "px-3 py-1.5"
                : "flex items-center gap-2 px-3 py-2",
              isActive
                ? "bg-gray-100 text-gray-900"
                : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
            )}
          >
            {!isHeader ? (
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
            ) : null}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function parseEventsListSegment(
  query: Record<string, string | string[] | undefined>,
): EventsListSegment {
  const raw = typeof query.segment === "string" ? query.segment : "all";
  if (raw === "active") return "active";
  if (raw === "completed") return "completed";
  if (raw === "reports") return "reports";
  return "all";
}

/** Top-bar list segments only — Reports lives under Events in the sidebar. */
export function EventsListHeaderNav({
  showReports = false,
}: {
  showReports?: boolean;
}) {
  const router = useRouter();
  if (!router.isReady) return null;
  if (router.pathname !== "/events/[workspaceId]/events") return null;

  const segment = parseEventsListSegment(router.query);
  if (!showReports && segment === "reports") return null;

  const onChange = (next: EventsListSegment) => {
    const qs: Record<string, string> = {};
    // Preserve list filters when switching among list segments; drop them for reports.
    if (next !== "reports") {
      for (const key of [
        "search",
        "objective",
        "event_type",
        "category",
        "team_id",
        "participation",
        "ordering",
        "view",
      ] as const) {
        const v = router.query[key];
        if (typeof v === "string" && v) qs[key] = v;
      }
    }
    if (next === "all") qs.segment = "all";
    else if (next === "active") qs.segment = "active";
    else if (next === "completed") qs.segment = "completed";
    else if (next === "reports") qs.segment = "reports";

    router.push(
      {
        pathname: router.pathname,
        query: mergeShallowQuery(router.pathname, router.query, qs),
      },
      undefined,
      { shallow: true },
    );
  };

  return (
    <EventsListSegmentTabs
      segment={segment}
      onChange={onChange}
      showReports={showReports}
      variant="header"
    />
  );
}
