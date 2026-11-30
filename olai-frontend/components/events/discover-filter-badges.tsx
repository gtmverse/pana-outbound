// event-management/frontend/components/events/discover-filter-badges.tsx
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { humanizeFilterLabel } from "@/components/events/discover-sidebar-filters";

interface FilterItem {
  key: string;
  label: string;
}

interface DiscoverFilterBadgesProps {
  category: string;
  country?: string;
  sponsorship?: string;
  region?: string;
  minScore: string;
  budgetMax: string;
  dateFrom: string;
  dateTo: string;
  onRemoveFilter: (key: string) => void;
  onClearAll: () => void;
}

export function DiscoverFilterBadges({
  category,
  country,
  sponsorship,
  region,
  minScore,
  budgetMax,
  dateFrom,
  dateTo,
  onRemoveFilter,
  onClearAll,
}: DiscoverFilterBadgesProps) {
  const filters: FilterItem[] = [];

  if (region) {
    filters.push({
      key: "region",
      label: `Region: ${humanizeFilterLabel(region)}`,
    });
  }

  if (country) {
    filters.push({
      key: "country",
      label: `Country: ${humanizeFilterLabel(country)}`,
    });
  }

  if (category) {
    filters.push({
      key: "category",
      label: `Industry: ${humanizeFilterLabel(category)}`,
    });
  }

  if (sponsorship) {
    filters.push({
      key: "sponsorship",
      label: `Sponsorship: ${humanizeFilterLabel(sponsorship)}`,
    });
  }

  if (minScore) {
    filters.push({ key: "min_icp_score", label: `ICP ≥ ${minScore}` });
  }

  if (budgetMax) {
    filters.push({ key: "budget_max", label: `Budget ≤ $${budgetMax}` });
  }

  if (dateFrom) {
    filters.push({ key: "date_from", label: `From: ${dateFrom}` });
  }

  if (dateTo) {
    filters.push({ key: "date_to", label: `To: ${dateTo}` });
  }

  if (filters.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {filters.map((filter) => (
        <Badge
          key={filter.key}
          variant="secondary"
          className="gap-1 rounded-lg border border-gray-200 bg-white p-2"
        >
          {filter.label}
          <button
            type="button"
            onClick={() => onRemoveFilter(filter.key)}
            className="rounded-full p-0.5 hover:bg-black/10"
            aria-label={`Remove ${filter.label} filter`}
          >
            <X className="h-3 w-3" />
          </button>
        </Badge>
      ))}

      <Button
        variant="outline"
        className="h-[33px] gap-1 rounded-lg border border-gray-200 bg-white"
        onClick={onClearAll}
      >
        Clear Filters
      </Button>
    </div>
  );
}
