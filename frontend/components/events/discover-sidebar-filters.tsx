// @ts-nocheck
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ALL = "__all__";

export function humanizeFilterLabel(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  const lower = value.toLowerCase();
  const known = {
    "smb-1-50": "SMB (1–50)",
    "smb (1–50)": "SMB (1–50)",
    "smb (1-50)": "SMB (1–50)",
    "enterprise-500": "Enterprise (500+)",
    "enterprise (500+)": "Enterprise (500+)",
    "mid-market-51-500": "Mid-market (51–500)",
    "mid-market (51–500)": "Mid-market (51–500)",
    "mixed-varies": "Mixed / Varies",
    "mixed / varies": "Mixed / Varies",
    "in-person": "In Person",
    "in person": "In Person",
    virtual: "Virtual",
    hybrid: "Hybrid",
    "500--1500": "$500 – $1,500",
    "500-1500": "$500 – $1,500",
    "1500--3000": "$1,500 – $3,000",
    "1500-3000": "$1,500 – $3,000",
    "3000+": "$3,000+",
    "3000-plus": "$3,000+",
    "under-500": "Under $500",
    "under $500": "Under $500",
    free: "Free",
    npd: "NPD",
    "not-publicly-disclosed": "Not Publicly Disclosed",
    "not publicly disclosed": "Not Publicly Disclosed",
    north_america: "North America",
    europe: "Europe",
    apac: "APAC",
    latam: "Latin America",
    mea: "Middle East & Africa",
  };
  if (known[lower]) return known[lower];
  if (/^\d+\+$/.test(lower)) {
    return `$${lower}`;
  }
  if (/^\d+--?\d+$/.test(lower)) {
    return `$${lower.replace(/--?/g, " – ")}`;
  }
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function FilterSelect({
  label,
  value,
  options = [],
  allLabel = "All",
  emptyLabel = "No options yet",
  onChange,
  className,
}) {
  const selectValue = value || ALL;
  const hasOptions = options.length > 0;

  return (
    <div className={cn("min-w-[140px] flex-1 space-y-1.5", className)}>
      <Label className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
        {label}
      </Label>
      <Select
        value={selectValue}
        onValueChange={(v) => onChange?.(v === ALL ? "" : v)}
        disabled={!hasOptions && !value}
      >
        <SelectTrigger className="h-9 rounded-lg border-gray-200 bg-white text-sm">
          <SelectValue placeholder={hasOptions ? allLabel : emptyLabel} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{allLabel}</SelectItem>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.count != null ? `${opt.label} (${opt.count})` : opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * Horizontal Discover filter bar — Date, Region, Country, ICP Fit,
 * Budget Range, Industry, Sponsorship Range.
 */
export function DiscoverSidebarFilters({
  className,
  region,
  regions = [],
  country,
  countries = [],
  industry,
  industries = [],
  sponsorship,
  sponsorships = [],
  minScore,
  budgetMax,
  dateFrom,
  dateTo,
  onChange,
  onClear,
  activeCount = 0,
}) {
  const set = (key, value) => onChange?.(key, value);

  return (
    <div
      className={cn(
        "rounded-2xl border border-gray-200 bg-white p-4 shadow-sm",
        className,
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-gray-900">
          Filters
          {activeCount > 0 && (
            <span className="ml-2 text-xs font-normal text-gray-500">
              {activeCount} active
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 rounded-lg px-2 text-xs text-gray-600 hover:text-gray-900"
          onClick={onClear}
          disabled={activeCount === 0}
        >
          Clear all
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1 space-y-1.5">
          <Label className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
            Date
          </Label>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateFrom || ""}
              onChange={(e) => set("date_from", e.target.value)}
              aria-label="Date from"
              className="h-9 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2 text-xs text-gray-800"
            />
            <span className="shrink-0 text-xs text-gray-400">–</span>
            <input
              type="date"
              value={dateTo || ""}
              onChange={(e) => set("date_to", e.target.value)}
              aria-label="Date to"
              className="h-9 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2 text-xs text-gray-800"
            />
          </div>
        </div>

        <FilterSelect
          label="Region"
          value={region}
          options={regions}
          allLabel="All regions"
          onChange={(v) => set("region", v)}
        />

        <FilterSelect
          label="Country"
          value={country}
          options={countries}
          allLabel="All countries"
          emptyLabel="No countries yet"
          onChange={(v) => set("country", v)}
        />

        <div className="min-w-[110px] space-y-1.5">
          <Label className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
            ICP Fit
          </Label>
          <input
            type="number"
            min={0}
            max={100}
            value={minScore || ""}
            onChange={(e) => set("min_icp_score", e.target.value)}
            placeholder="0–100"
            className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-sm text-gray-800"
          />
        </div>

        <div className="min-w-[110px] space-y-1.5">
          <Label className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
            Budget Range
          </Label>
          <input
            type="number"
            min={0}
            value={budgetMax || ""}
            onChange={(e) => set("budget_max", e.target.value)}
            placeholder="Max $"
            className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-sm text-gray-800"
          />
        </div>

        <FilterSelect
          label="Industry"
          value={industry}
          options={industries}
          onChange={(v) => set("category", v)}
        />

        <FilterSelect
          label="Sponsorship Range"
          value={sponsorship}
          options={sponsorships}
          allLabel="All ranges"
          emptyLabel="No ranges yet"
          onChange={(v) => set("sponsorship", v)}
        />
      </div>
    </div>
  );
}
