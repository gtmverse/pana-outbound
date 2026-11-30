import { Search, X } from "lucide-react";
import {
  buildActiveLeadFilterChips,
  type ActiveLeadFilterChip,
} from "@/lib/leads-active-filter-chips";
import type { LeadCustomFieldFilterDefinition } from "@/lib/leads-custom-field-filters";

interface LeadsActiveFiltersBarProps {
  filters: Record<string, string>;
  search?: string;
  onFilterChange: (key: string, value: string) => void;
  onClearSearch?: () => void;
  onClearAll: () => void;
  events?: Array<{ id: string; name?: string }>;
  teams?: Array<{ team_id: string; name?: string }>;
  statuses?: Array<{ slug: string; name?: string; label?: string }>;
  filterableCustomFields?: LeadCustomFieldFilterDefinition[];
}

function FilterChip({
  chip,
  onRemove,
}: {
  chip: ActiveLeadFilterChip;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-gray-200 bg-white py-1 pl-2.5 pr-1 text-xs shadow-sm">
      <span className="truncate text-gray-500">{chip.label}:</span>
      <span className="truncate font-medium text-gray-900">{chip.value}</span>
      <button
        type="button"
        onClick={onRemove}
        className="ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
        aria-label={`Remove ${chip.label} filter`}
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

export function LeadsActiveFiltersBar({
  filters,
  search,
  onFilterChange,
  onClearSearch,
  onClearAll,
  events,
  teams,
  statuses,
  filterableCustomFields,
}: LeadsActiveFiltersBarProps) {
  const chips = buildActiveLeadFilterChips({
    filters,
    events,
    teams,
    statuses,
    filterableCustomFields,
  });
  const hasSearch = Boolean(search?.trim());
  const visible = chips.length > 0 || hasSearch;

  if (!visible) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200/90 bg-gray-50/60 px-3 py-2.5">
      <span className="shrink-0 text-xs font-medium text-gray-500">
        Active filters
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {chips.map((chip) => (
          <FilterChip
            key={chip.key}
            chip={chip}
            onRemove={() => onFilterChange(chip.key, chip.clearValue)}
          />
        ))}
        {hasSearch ? (
          <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-gray-200 bg-white py-1 pl-2.5 pr-1 text-xs shadow-sm">
            <Search className="h-3 w-3 shrink-0 text-gray-400" />
            <span className="truncate font-medium text-gray-900">
              {search?.trim()}
            </span>
            <button
              type="button"
              onClick={onClearSearch}
              className="ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              aria-label="Clear search"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onClearAll}
        className="shrink-0 text-xs font-medium text-gray-500 transition-colors hover:text-gray-900"
      >
        Clear all
      </button>
    </div>
  );
}
