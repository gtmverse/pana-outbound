import type { ReactNode } from "react";
import { Plus } from "lucide-react";

interface OverviewSectionProps {
  title: string;
  children: ReactNode;
  count?: number;
  onViewAll?: () => void;
  onAdd?: () => void;
}

export function OverviewSection({
  title,
  children,
  count,
  onViewAll,
  onAdd,
}: OverviewSectionProps) {
  return (
    <section className="rounded-xl border border-[#e5e7eb] bg-white px-6 py-4 sm:px-8 sm:py-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-gray-900">
          {title}
          {count !== undefined ? (
            <span className="ml-1.5 font-normal tabular-nums text-gray-400">
              ({count})
            </span>
          ) : null}
        </h3>
        <div className="flex items-center gap-2">
          {onAdd ? (
            <button
              type="button"
              onClick={onAdd}
              className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label={`Add ${title.toLowerCase()}`}
            >
              <Plus className="h-4 w-4" />
            </button>
          ) : null}
          {onViewAll ? (
            <button
              type="button"
              onClick={onViewAll}
              className="text-sm text-gray-500 transition-colors hover:text-gray-900"
            >
              View all
            </button>
          ) : null}
        </div>
      </div>
      {children}
    </section>
  );
}
