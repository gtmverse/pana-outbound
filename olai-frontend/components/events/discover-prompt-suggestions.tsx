// @ts-nocheck
import { Lightbulb } from "lucide-react";
import type { DiscoverPromptSuggestion } from "@/lib/discoverPromptSuggestions";
import { cn } from "@/lib/utils";

export function DiscoverPromptSuggestions({
  items = [],
  activePrompt = "",
  onSelect,
  className,
}) {
  if (!items.length) return null;

  return (
    <div className={cn("mx-auto w-full max-w-3xl text-left", className)}>
      <div className="mb-2 flex items-center gap-1.5 px-1 text-xs font-medium text-gray-700/90">
        <Lightbulb className="h-3.5 w-3.5" />
        Suggested searches
      </div>
      <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
        {items.map((item: DiscoverPromptSuggestion) => {
          const isActive = item.prompt === activePrompt;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect?.(item.prompt)}
              className={cn(
                "inline-flex max-w-full items-center rounded-full border px-3 py-1.5 text-left text-xs font-medium shadow-sm backdrop-blur-sm transition-colors",
                isActive
                  ? "border-gray-900/20 bg-gray-900 text-white"
                  : "border-white/80 bg-white/90 text-gray-800 hover:bg-white",
              )}
              title={item.prompt}
            >
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
