/** Query param prefix for lead custom field filters (cf_<fieldName>=value). */
export const LEAD_CUSTOM_FIELD_FILTER_PREFIX = "cf_";

export type LeadCustomFieldFilterDefinition = {
  name: string;
  label: string;
  type: string;
  options?: unknown[];
  is_active?: boolean;
};

export function leadCustomFieldFilterKey(fieldName: string): string {
  return `${LEAD_CUSTOM_FIELD_FILTER_PREFIX}${fieldName}`;
}

export function parseLeadCustomFieldFilters(
  query: Record<string, unknown>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(query)) {
    if (!key.startsWith(LEAD_CUSTOM_FIELD_FILTER_PREFIX)) continue;
    out[key] = typeof raw === "string" ? raw : "all";
  }
  return out;
}

/** Custom field types the lead list API supports via cf_<name> query params. */
export const FILTERABLE_LEAD_CUSTOM_FIELD_TYPES = [
  "short_text",
  "long_text",
  "number",
  "single_select",
  "multi_select",
  "checkbox",
  "date",
  "url",
  "email",
  "phone",
  "rating",
] as const;

export type LeadCustomFieldFilterKind = "options" | "text";

export function isFilterableLeadCustomField(
  field: LeadCustomFieldFilterDefinition,
): boolean {
  if (field.is_active === false) return false;
  return FILTERABLE_LEAD_CUSTOM_FIELD_TYPES.includes(
    field.type as (typeof FILTERABLE_LEAD_CUSTOM_FIELD_TYPES)[number],
  );
}

export function getCustomFieldFilterKind(
  field: LeadCustomFieldFilterDefinition,
): LeadCustomFieldFilterKind {
  if (field.type === "checkbox" || field.type === "rating") {
    return "options";
  }
  if (field.type === "single_select" || field.type === "multi_select") {
    return getCustomFieldFilterOptions(field).length > 0 ? "options" : "text";
  }
  return "text";
}

export function getCustomFieldFilterPlaceholder(
  field: LeadCustomFieldFilterDefinition,
): string {
  switch (field.type) {
    case "number":
      return "Enter number…";
    case "date":
      return "Enter date…";
    case "email":
      return "Search email…";
    case "phone":
      return "Search phone…";
    case "url":
      return "Search URL…";
    case "long_text":
      return "Search text…";
    default:
      return "Search…";
  }
}

export function normalizeCustomFieldOptionLabel(option: unknown): string {
  if (option == null) return "";
  if (typeof option === "string") return option;
  if (typeof option === "object" && option !== null) {
    const obj = option as { label?: string; value?: string };
    return String(obj.label ?? obj.value ?? "");
  }
  return String(option);
}

export function normalizeCustomFieldOptionValue(option: unknown): string {
  if (option == null) return "";
  if (typeof option === "string") return option;
  if (typeof option === "object" && option !== null) {
    const obj = option as { value?: string; label?: string };
    return String(obj.value ?? obj.label ?? "");
  }
  return String(option);
}

export function getCustomFieldFilterOptions(
  field: LeadCustomFieldFilterDefinition,
): { value: string; label: string }[] {
  if (field.type === "checkbox") {
    return [
      { value: "true", label: "Yes" },
      { value: "false", label: "No" },
    ];
  }
  if (field.type === "rating") {
    return [1, 2, 3, 4, 5].map((n) => ({
      value: String(n),
      label: n === 1 ? "1 star" : `${n} stars`,
    }));
  }
  const raw = Array.isArray(field.options) ? field.options : [];
  const seen = new Set<string>();
  const options: { value: string; label: string }[] = [];
  for (const item of raw) {
    const value = normalizeCustomFieldOptionValue(item);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    options.push({
      value,
      label: normalizeCustomFieldOptionLabel(item) || value,
    });
  }
  return options;
}
