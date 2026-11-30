import { useMemo, useState } from "react";
import { Check, ChevronDown, LayoutGrid, Search, X } from "lucide-react";
import TemplateThumbnail from "@/components/business-cards/TemplateThumbnail";
import { INDIVIDUAL_BUSINESS_CARD_TEMPLATES } from "@/components/business-cards/templates-config";
import type {
  BusinessCard,
  BusinessCardTemplate,
} from "@/components/business-cards/types";
import { IndividualEmptyState } from "@/components/individual/IndividualWorkspacePage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  INDIVIDUAL_CARD_INDUSTRIES,
  individualCardIndustryLabel,
  individualCardTemplateMeta,
} from "@/lib/individualBusinessCardCatalog";
import { cn } from "@/lib/utils";

type SortId = "most-used" | "name";

export function IndividualCardIndustryMenu({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const selected =
    INDIVIDUAL_CARD_INDUSTRIES.find((row) => row.id === value) ||
    INDIVIDUAL_CARD_INDUSTRIES[0];
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn("h-9 w-full justify-between gap-2 font-normal", className)}
        >
          <span className="truncate">{selected.label}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[12rem]">
        {INDIVIDUAL_CARD_INDUSTRIES.map((option) => {
          const isActive = value === option.id;
          return (
            <DropdownMenuItem
              key={option.id}
              className="gap-2"
              onSelect={() => onChange(option.id)}
            >
              {isActive ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <span className="inline-block w-4 shrink-0" />
              )}
              {option.label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function industryCounts() {
  const counts: Record<string, number> = {
    all: INDIVIDUAL_BUSINESS_CARD_TEMPLATES.length,
  };
  for (const industry of INDIVIDUAL_CARD_INDUSTRIES) {
    if (industry.id === "all") continue;
    counts[industry.id] = INDIVIDUAL_BUSINESS_CARD_TEMPLATES.filter(
      (template) =>
        individualCardTemplateMeta(template.id).industry === industry.id,
    ).length;
  }
  return counts;
}

export function IndividualBusinessCardTemplates({
  card,
  onUse,
}: {
  card: BusinessCard | null;
  onUse: (template: BusinessCardTemplate) => void;
}) {
  const [industryFilter, setIndustryFilter] = useState<string>("all");
  const [sort, setSort] = useState<SortId>("most-used");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => industryCounts(), []);
  // Only list categories that have templates.
  const industries = INDIVIDUAL_CARD_INDUSTRIES.filter(
    (row) => row.id === "all" || (counts[row.id] ?? 0) > 0,
  );
  const selectedIndustry =
    INDIVIDUAL_CARD_INDUSTRIES.find((row) => row.id === industryFilter) ||
    INDIVIDUAL_CARD_INDUSTRIES[0];

  const templates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = INDIVIDUAL_BUSINESS_CARD_TEMPLATES.filter((template) => {
      const meta = individualCardTemplateMeta(template.id);
      if (industryFilter !== "all" && meta.industry !== industryFilter) return false;
      if (!needle) return true;
      return [meta.label, template.name, individualCardIndustryLabel(meta.industry)]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
    if (sort === "name") {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
    }
    return filtered;
  }, [industryFilter, sort, query]);

  return (
    <div className="flex min-w-0 flex-col gap-6 lg:flex-row lg:items-start">
      <aside className="w-full shrink-0 lg:sticky lg:top-16 lg:z-10 lg:max-h-[calc(100vh-8.5rem)] lg:w-[220px] lg:self-start lg:overflow-y-auto lg:pt-1 lg:border-r lg:border-gray-100 lg:bg-white lg:pr-5 dark:lg:border-border dark:lg:bg-transparent">
        <p className="px-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400">
          Categories
        </p>
        <nav className="mt-2 space-y-0.5" aria-label="Industry">
          {industries.map((industry, index) => {
            const isActive = industryFilter === industry.id;
            const count = counts[industry.id] ?? 0;
            return (
              <div key={industry.id}>
                {index === 1 ? (
                  <div className="my-2 border-t border-gray-100" />
                ) : null}
                <button
                  type="button"
                  onClick={() => setIndustryFilter(industry.id)}
                  className={cn(
                    "flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-sm transition-colors",
                    isActive
                      ? "bg-gray-100 font-medium text-gray-900"
                      : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
                  )}
                >
                  <span className="truncate">{industry.label}</span>
                  <span
                    className={cn(
                      "ml-2 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] tabular-nums",
                      isActive
                        ? "bg-white text-gray-700 shadow-sm"
                        : "text-gray-400",
                    )}
                  >
                    {count}
                  </span>
                </button>
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-16 z-10 -mt-1 mb-5 flex flex-wrap items-center justify-between gap-3 bg-white pb-3 pt-1 dark:bg-background">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-gray-900">
              {selectedIndustry.label}
            </h2>
            <p className="text-xs text-muted-foreground">
              {templates.length} template{templates.length === 1 ? "" : "s"}
              {query.trim() ? ` matching “${query.trim()}”` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
          <div className="relative w-[200px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search templates"
              aria-label="Search templates"
              className="h-9 pl-8 pr-8 text-sm"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:text-gray-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <Label
            htmlFor="template-sort"
            className="sr-only"
          >
            Sort
          </Label>
          <Select
            value={sort}
            onValueChange={(value) => setSort(value as SortId)}
          >
            <SelectTrigger id="template-sort" className="h-9 w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="most-used">Most used</SelectItem>
              <SelectItem value="name">Name</SelectItem>
            </SelectContent>
          </Select>
          </div>
        </div>

        {templates.length === 0 ? (
          <div className="flex min-h-[420px] flex-1 items-center justify-center px-6">
            <IndividualEmptyState
              icon={LayoutGrid}
              title="No templates"
              description={
                query.trim()
                  ? `Nothing matches “${query.trim()}”. Try another name or category.`
                  : `Nothing in ${selectedIndustry.label} yet. Choose another category or view all templates.`
              }
              action={
                query.trim() ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => setQuery("")}>
                    Clear search
                  </Button>
                ) : industryFilter !== "all" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIndustryFilter("all")}
                  >
                    View all templates
                  </Button>
                ) : null
              }
            />
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] justify-items-center gap-x-6 gap-y-8 pb-2">
              {templates.map((template) => {
                const isCurrent = card?.layout_id === template.id;
                const meta = individualCardTemplateMeta(template.id);
                const industryLabel = individualCardIndustryLabel(meta.industry);
                return (
                  <article
                    key={template.id}
                    className="flex w-[196px] flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => onUse(template)}
                      aria-label={`${isCurrent ? "Edit" : "Use"} ${meta.label} template`}
                      className={cn(
                        "group relative block cursor-pointer rounded-2xl text-left outline-none transition-all duration-200",
                        "hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                        isCurrent && "ring-2 ring-primary ring-offset-2",
                      )}
                    >
                      <TemplateThumbnail
                        template={template}
                        size="lg"
                        className="shrink-0 pointer-events-none select-none"
                      />
                      <span className="pointer-events-none absolute inset-0 flex items-end justify-center rounded-2xl bg-gradient-to-t from-black/45 via-black/0 to-transparent pb-4 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                        <span className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-gray-900 shadow-md">
                          {isCurrent ? "Edit card" : "Use template"}
                        </span>
                      </span>
                    </button>
                    <div className="mt-3 flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-sm font-medium leading-5 text-gray-900"
                          title={meta.label}
                        >
                          {meta.label}
                        </p>
                        <p className="truncate text-xs leading-4 text-muted-foreground">
                          {industryLabel}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 rounded-full px-2.5 text-xs"
                        onClick={() => onUse(template)}
                      >
                        {isCurrent ? "Edit" : "Use"}
                      </Button>
                    </div>
                  </article>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
}
