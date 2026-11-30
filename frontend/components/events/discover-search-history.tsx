// @ts-nocheck
import { Clock, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDiscoverSearchAge } from "@/lib/discoverSearchCache";
import { cn } from "@/lib/utils";

export function DiscoverSearchHistory({
  items = [],
  activePrompt = "",
  onRestore,
  onClearHistory,
  className,
}) {
  if (!items.length) return null;

  return (
    <div className={cn("mx-auto w-full max-w-3xl text-left", className)}>
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 text-xs font-medium text-gray-700/90">
          <History className="h-3.5 w-3.5" />
          Recent searches
        </div>
        {onClearHistory && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 rounded-lg px-2 text-xs text-gray-600 hover:bg-white/70 hover:text-gray-900"
            onClick={onClearHistory}
          >
            Clear history
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => {
          const isActive = item.prompt === activePrompt;
          return (
            <button
              key={item.prompt}
              type="button"
              onClick={() => onRestore?.(item.prompt)}
              className={cn(
                "group inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-left text-xs shadow-sm backdrop-blur-sm transition-colors",
                isActive
                  ? "border-gray-900/20 bg-gray-900 text-white"
                  : "border-white/80 bg-white/90 text-gray-800 hover:bg-white",
              )}
              title={item.prompt}
            >
              <span className="truncate font-medium">{item.prompt}</span>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 tabular-nums",
                  isActive ? "text-white/75" : "text-gray-500",
                )}
              >
                <Clock className="h-3 w-3" />
                {formatDiscoverSearchAge(item.searchedAt)}
                {item.resultCount != null ? ` · ${item.resultCount}` : ""}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
