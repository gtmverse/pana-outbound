import { useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import TemplateThumbnail from "@/components/business-cards/TemplateThumbnail";
import { INDIVIDUAL_BUSINESS_CARD_TEMPLATES } from "@/components/business-cards/templates-config";
import type {
  BusinessCard,
  BusinessCardTemplate,
} from "@/components/business-cards/types";
import { Button } from "@/components/ui/button";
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

export function IndividualBusinessCardTemplates({
  card,
  onUse,
}: {
  card: BusinessCard | null;
  onUse: (template: BusinessCardTemplate) => void;
}) {
  const [sort, setSort] = useState<SortId>("most-used");

  const templates = useMemo(() => {
    if (sort === "name") {
      return [...INDIVIDUAL_BUSINESS_CARD_TEMPLATES].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
    }
    return INDIVIDUAL_BUSINESS_CARD_TEMPLATES;
  }, [sort]);

  return (
    <div className="flex min-w-0 flex-col">
        <div className="mb-5 flex items-center justify-end gap-2">
          <Label
            htmlFor="template-sort"
            className="text-sm text-muted-foreground"
          >
            Sort
          </Label>
          <Select
            value={sort}
            onValueChange={(value) => setSort(value as SortId)}
          >
            <SelectTrigger id="template-sort" className="h-9 w-[140px] border-gray-200 bg-white text-gray-900">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="most-used">Most used</SelectItem>
              <SelectItem value="name">Name</SelectItem>
            </SelectContent>
          </Select>
        </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(228px,1fr))] gap-5 pb-2">
              {templates.map((template) => {
                const isCurrent = card?.layout_id === template.id;
                const meta = individualCardTemplateMeta(template.id);
                const industryLabel = individualCardIndustryLabel(meta.industry);
                return (
                  <article
                    key={template.id}
                    className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-sm"
                  >
                    <div
                      className="flex cursor-pointer justify-center bg-[#FFF9F6] px-4 py-4"
                      onClick={() => onUse(template)}
                    >
                      <TemplateThumbnail
                        template={template}
                        size="lg"
                        className="shrink-0 shadow-sm pointer-events-none select-none"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-3.5 py-3">
                      <div className="min-w-0">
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
                        className="h-8 shrink-0 rounded-full px-3.5 text-xs"
                        onClick={() => onUse(template)}
                      >
                        {isCurrent ? "Edit" : "Use"}
                      </Button>
                    </div>
                  </article>
                );
              })}
          </div>
    </div>
  );
}
