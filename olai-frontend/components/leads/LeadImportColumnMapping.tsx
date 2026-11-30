import { useMemo } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  buildLeadImportFieldOptions,
  CUSTOM_FIELD_MAPPING_PREFIX,
  getSampleValues,
  isCustomFieldMapping,
  isIgnoredImportHeader,
  validateColumnMapping,
  type LeadImportCustomFieldDefinition,
  type LeadImportFieldOption,
  type LeadImportFieldValue,
  type LeadImportPreviewField,
} from "@/lib/lead-import-fields";

interface LeadImportColumnMappingProps {
  headers: string[];
  columnMapping: Record<string, LeadImportFieldValue | "__none__">;
  onMappingChange: (
    header: string,
    value: LeadImportFieldValue | "__none__",
  ) => void;
  sampleRows: Record<string, string>[];
  customFields?: LeadImportCustomFieldDefinition[];
  /** Lead fields from the import preview; older APIs don't send them. */
  standardFields?: LeadImportPreviewField[];
}

type FieldSection = [name: string, options: LeadImportFieldOption[]];

/**
 * Lead-field dropdown grouped into categories (Contact, Company, …); hovering
 * a category opens its fields in a menu to the right.
 */
function LeadFieldPicker({
  value,
  topOptions,
  sections,
  onChange,
}: {
  value: LeadImportFieldValue | "__none__";
  topOptions: LeadImportFieldOption[];
  sections: FieldSection[];
  onChange: (value: LeadImportFieldValue | "__none__") => void;
}) {
  const selectedLabel =
    [...topOptions, ...sections.flatMap(([, options]) => options)].find(
      (o) => o.value === value,
    )?.label ?? "Don't import";

  const renderOption = (opt: LeadImportFieldOption) => {
    const selected = opt.value === value;
    return (
      <DropdownMenuItem
        key={opt.value}
        onSelect={() => onChange(opt.value)}
        className={cn("relative pl-8 text-gray-900", selected && "font-medium")}
      >
        {selected ? <Check className="absolute left-2" /> : null}
        <span className="truncate">{opt.label}</span>
      </DropdownMenuItem>
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-gray-200 bg-white px-3 text-left text-sm text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <span className="truncate">{selectedLabel}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[15rem]"
      >
        {topOptions.map(renderOption)}
        {sections.map(([name, options]) => {
          const holdsSelected = options.some((o) => o.value === value);
          return (
            <DropdownMenuSub key={name}>
              <DropdownMenuSubTrigger className="font-medium text-gray-700">
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <span
                  className={cn(
                    "max-w-[8rem] truncate text-xs font-normal",
                    holdsSelected ? "text-gray-500" : "text-gray-400",
                  )}
                >
                  {holdsSelected ? selectedLabel : options.length}
                </span>
              </DropdownMenuSubTrigger>
              {/* Portalled so the parent menu's scroll area doesn't clip it. */}
              <DropdownMenuPortal>
                <DropdownMenuSubContent
                  sideOffset={4}
                  className="max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[13rem] overflow-y-auto"
                >
                  {options.map(renderOption)}
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function LeadImportColumnMapping({
  headers,
  columnMapping,
  onMappingChange,
  sampleRows,
  customFields = [],
  standardFields,
}: LeadImportColumnMappingProps) {
  const visibleHeaders = useMemo(
    () => headers.filter((header) => !isIgnoredImportHeader(header)),
    [headers],
  );

  const fieldOptions = useMemo(() => {
    const base = buildLeadImportFieldOptions(customFields, standardFields);
    const known = new Set(base.map((opt) => opt.value));
    const extras: LeadImportFieldOption[] = [];

    for (const value of Object.values(columnMapping)) {
      if (
        value &&
        value !== "__none__" &&
        isCustomFieldMapping(value) &&
        !known.has(value)
      ) {
        extras.push({
          value,
          label: value.slice(CUSTOM_FIELD_MAPPING_PREFIX.length),
          group: "custom",
        });
      }
    }

    return extras.length ? [...base, ...extras] : base;
  }, [customFields, standardFields, columnMapping]);

  const standardOptions = useMemo(
    () => fieldOptions.filter((opt) => opt.group !== "custom"),
    [fieldOptions],
  );

  const customOptions = useMemo(
    () => fieldOptions.filter((opt) => opt.group === "custom"),
    [fieldOptions],
  );

  // Standard fields grouped by section, in first-seen order, then custom
  // fields; options with no section (e.g. "Don't import") stay at the top.
  const { unsectioned, sections } = useMemo(() => {
    const top: LeadImportFieldOption[] = [];
    const bySection = new Map<string, LeadImportFieldOption[]>();
    for (const opt of standardOptions) {
      if (!opt.section) {
        top.push(opt);
        continue;
      }
      const list = bySection.get(opt.section) ?? [];
      list.push(opt);
      bySection.set(opt.section, list);
    }
    const grouped: FieldSection[] = Array.from(bySection.entries());
    if (customOptions.length > 0) grouped.push(["Custom fields", customOptions]);
    return { unsectioned: top, sections: grouped };
  }, [standardOptions, customOptions]);

  const validationError = useMemo(
    () => validateColumnMapping(columnMapping),
    [columnMapping],
  );

  const duplicateTargets = useMemo(() => {
    const counts: Partial<Record<LeadImportFieldValue, number>> = {};
    for (const v of Object.values(columnMapping)) {
      if (v && v !== "__none__") {
        counts[v] = (counts[v] ?? 0) + 1;
      }
    }
    return new Set(
      Object.entries(counts)
        .filter(([, n]) => (n ?? 0) > 1)
        .map(([k]) => k as LeadImportFieldValue),
    );
  }, [columnMapping]);

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-gray-200 overflow-hidden">
        <div className="grid grid-cols-[1fr,15rem] gap-6 px-5 py-2.5 bg-gray-50/90 border-b border-gray-200">
          <span className="text-xs font-medium text-gray-500">File column</span>
          <span className="text-xs font-medium text-gray-500">Lead field</span>
        </div>
        <ul className="max-h-[min(44vh,380px)] overflow-y-auto divide-y divide-gray-100">
          {visibleHeaders.map((header) => {
            const samples = getSampleValues(header, sampleRows, 1);
            const rawValue = columnMapping[header] ?? "__none__";
            const value = rawValue === "assigned_to" ? "__none__" : rawValue;
            const isDup =
              value !== "__none__" && duplicateTargets.has(value);

            return (
              <li
                key={header}
                className="grid grid-cols-1 sm:grid-cols-[1fr,15rem] gap-3 sm:gap-6 px-5 py-3.5"
              >
                <div className="min-w-0">
                  <p
                    className="text-sm font-medium text-gray-900 truncate"
                    title={header}
                  >
                    {header}
                  </p>
                  {samples[0] ? (
                    <p className="text-xs text-gray-400 truncate mt-0.5">
                      {samples[0]}
                    </p>
                  ) : null}
                  {isDup ? (
                    <p className="text-xs text-amber-700 mt-1">
                      Duplicate mapping
                    </p>
                  ) : null}
                </div>
                <LeadFieldPicker
                  value={value}
                  topOptions={unsectioned}
                  sections={sections}
                  onChange={(next) => onMappingChange(header, next)}
                />
              </li>
            );
          })}
        </ul>
      </div>

      {validationError ? (
        <p
          className="text-sm text-amber-800 rounded-md bg-amber-50 px-3 py-2 border border-amber-100"
          role="alert"
        >
          {validationError}
        </p>
      ) : null}
    </div>
  );
}

export { validateColumnMapping };
