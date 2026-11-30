import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

type SettingsListToolbarProps = {
  search: string;
  onSearchChange: (value: string) => void;
  placeholder?: string;
  children?: React.ReactNode;
  className?: string;
};

export function SettingsListToolbar({
  search,
  onSearchChange,
  placeholder = "Search…",
  children,
  className,
}: SettingsListToolbarProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="relative min-w-0 w-full sm:max-w-md sm:flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={placeholder}
          className="h-9 w-full rounded-xl border border-transparent bg-gray-50 pl-9 pr-9 text-sm text-gray-900 outline-none transition-all placeholder:text-gray-400 focus:border-primary/35 focus:bg-white focus:ring-4 focus:ring-primary/10"
          aria-label={placeholder}
        />
        {search ? (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      {children ? <div className="shrink-0 sm:ml-4">{children}</div> : null}
    </div>
  );
}
