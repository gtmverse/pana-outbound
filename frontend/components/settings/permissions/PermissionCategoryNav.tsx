// @ts-nocheck
import { useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Monitor,
  Receipt,
  UserStar,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { CATEGORIES } from "./metadata";

interface PermissionCategoryNavProps {
  activeKey: string;
  onSelect: (key: string) => void;
}

const ICONS = {
  event: CalendarDays,
  lead: UserStar,
  demo: Monitor,
  expense: Receipt,
  budget: Receipt,
};

export function PermissionCategoryNav({
  activeKey,
  onSelect,
}: PermissionCategoryNavProps) {
  const [eventsExpanded, setEventsExpanded] = useState(true);

  return (
    <nav className="flex w-52 shrink-0 flex-col gap-1 overflow-y-auto border-r border-gray-200 bg-gray-50/80 p-3">
      <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
        Modules
      </p>

      {CATEGORIES.map((cat) => {
        const Icon = ICONS[cat.key] || CalendarDays;
        const hasSubmodules = !!cat.submodules?.length;
        const isParentActive =
          activeKey === cat.key ||
          (hasSubmodules && cat.submodules!.some((s) => s.key === activeKey));
        const isDirectActive = activeKey === cat.key;

        if (hasSubmodules) {
          return (
            <div key={cat.key}>
              <button
                type="button"
                onClick={() => {
                  onSelect(cat.key);
                  setEventsExpanded((prev) => !prev);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm font-medium transition-colors",
                  isParentActive
                    ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200/80"
                    : "text-gray-600 hover:bg-white/80 hover:text-gray-900",
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-gray-500" />
                <span className="flex-1 truncate">{cat.label}</span>
                {eventsExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                )}
              </button>

              {eventsExpanded ? (
                <div className="ml-2 mt-0.5 flex flex-col gap-0.5 border-l border-gray-200 pl-2">
                  {cat.submodules!.map((sub) => {
                    const isSubActive = activeKey === sub.key;
                    return (
                      <button
                        key={sub.key}
                        type="button"
                        onClick={() => onSelect(sub.key)}
                        className={cn(
                          "flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors",
                          isSubActive
                            ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200/80"
                            : "text-gray-500 hover:bg-white/80 hover:text-gray-800",
                        )}
                      >
                        <span className="truncate">{sub.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        }

        return (
          <button
            key={cat.key}
            type="button"
            onClick={() => onSelect(cat.key)}
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm font-medium transition-colors",
              isDirectActive
                ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200/80"
                : "text-gray-600 hover:bg-white/80 hover:text-gray-900",
            )}
          >
            <Icon className="h-3.5 w-3.5 shrink-0 text-gray-500" />
            <span className="truncate">{cat.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
