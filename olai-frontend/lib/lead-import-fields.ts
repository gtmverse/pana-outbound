/**
 * Lead field keys a CSV column can map to. The full list comes from the
 * import preview (`fields`), so it isn't repeated here.
 */
export type LeadImportCanonicalField = string;

export const CUSTOM_FIELD_MAPPING_PREFIX = "custom:";

export type LeadImportCustomFieldMapping =
  `${typeof CUSTOM_FIELD_MAPPING_PREFIX}${string}`;

export type LeadImportFieldValue =
  | LeadImportCanonicalField
  | LeadImportCustomFieldMapping;

export type LeadImportFieldOption = {
  value: LeadImportFieldValue | "__none__";
  label: string;
  required?: boolean;
  group?: "standard" | "custom";
  /** Heading the option is listed under in the mapping dropdown. */
  section?: string;
};

/** One entry of the import preview's `fields`. */
export type LeadImportPreviewField = {
  value: string;
  label: string;
  section?: string;
  required?: boolean;
};

const DONT_IMPORT_OPTION: LeadImportFieldOption = {
  value: "__none__",
  label: "Don't import",
  group: "standard",
};

/** Used only when the API predates the preview's `fields` list. */
export const LEAD_IMPORT_STANDARD_FIELD_OPTIONS: LeadImportFieldOption[] = [
  DONT_IMPORT_OPTION,
  { value: "email", label: "Email", group: "standard" },
  { value: "phone", label: "Phone", group: "standard" },
  { value: "first_name", label: "First Name", required: true, group: "standard" },
  { value: "last_name", label: "Last Name", group: "standard" },
  { value: "display_name", label: "Full Name", group: "standard" },
  { value: "company", label: "Company", required: true, group: "standard" },
  { value: "job_title", label: "Job Title", group: "standard" },
  { value: "event_name", label: "Event", group: "standard" },
];

/** @deprecated Use buildLeadImportFieldOptions */
export const LEAD_IMPORT_FIELD_OPTIONS = LEAD_IMPORT_STANDARD_FIELD_OPTIONS;

export interface LeadImportCustomFieldDefinition {
  id: string;
  name: string;
  label: string;
  type?: string;
  is_active?: boolean;
}

export function customFieldMappingValue(name: string): LeadImportCustomFieldMapping {
  return `${CUSTOM_FIELD_MAPPING_PREFIX}${name}`;
}

export function isCustomFieldMapping(
  value: string,
): value is LeadImportCustomFieldMapping {
  return value.startsWith(CUSTOM_FIELD_MAPPING_PREFIX);
}

export function buildLeadImportFieldOptions(
  customFields: LeadImportCustomFieldDefinition[] = [],
  standardFields?: LeadImportPreviewField[],
): LeadImportFieldOption[] {
  const allowedStandard = standardFields?.filter(
    (field) => field.value !== "assigned_to",
  );
  const standard: LeadImportFieldOption[] = allowedStandard?.length
    ? [
        DONT_IMPORT_OPTION,
        ...allowedStandard.map((field) => ({
          value: field.value,
          label: field.label,
          required: field.required,
          section: field.section,
          group: "standard" as const,
        })),
      ]
    : LEAD_IMPORT_STANDARD_FIELD_OPTIONS.filter((f) => f.value !== "assigned_to");

  const activeCustom = customFields.filter((f) => f.is_active !== false);
  if (activeCustom.length === 0) {
    return standard;
  }

  return [
    ...standard,
    ...activeCustom.map((field) => ({
      value: customFieldMappingValue(field.name),
      label: field.label,
      group: "custom" as const,
    })),
  ];
}

export type CsvColumnMapping = Record<string, LeadImportFieldValue>;

export interface LeadImportPreviewResponse {
  headers: string[];
  suggested_mapping: Record<string, string>;
  mapping_inferred_by_ai: boolean;
  row_count: number;
  sample_rows: Record<string, string>[];
  /** Every lead field the import can fill, in display order. */
  fields?: LeadImportPreviewField[];
  /** Empty cells per column (rows a mapped Email column would leave blank). */
  empty_counts?: Record<string, number>;
  /** Product credits per "Find missing emails" lookup; "0" when not billed. */
  enrichment_credits_per_lead?: string;
}

/** Progress + net product credits for an import's email lookups. */
export interface LeadImportEnrichmentStatus {
  total: number;
  completed: number;
  pending: number;
  /** Finished with an Apollo match (full Enrich). */
  enriched: number;
  found: number;
  not_found: number;
  failed: number;
  insufficient_credits: number;
  credits_per_lead: string;
  credits_consumed: string;
  balance: string;
}

/** A value the import skipped because it matched no option. */
export interface LeadImportWarning {
  field: string;
  value: string;
  rows: number;
}

function isKnownFieldValue(
  value: string,
  allowedValues: Set<string>,
): value is LeadImportFieldValue {
  if (allowedValues.has(value)) {
    return true;
  }
  // Trust backend-suggested custom field mappings before definitions load.
  return isCustomFieldMapping(value);
}

export function isIgnoredImportHeader(header: string): boolean {
  const norm = header.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  return (
    norm === "assigned to" ||
    norm === "assign to" ||
    norm === "assigned to sales rep" ||
    norm === "assign to sales rep" ||
    norm === "assigned to id" ||
    norm === "sales rep" ||
    norm === "assigned rep"
  );
}

/** Build per-column mapping state from API suggestion. */
export function mappingFromSuggestion(
  headers: string[],
  suggested: Record<string, string>,
  customFields: LeadImportCustomFieldDefinition[] = [],
  standardFields?: LeadImportPreviewField[],
): Record<string, LeadImportFieldValue | "__none__"> {
  const allowedValues = new Set<string>(
    buildLeadImportFieldOptions(customFields, standardFields)
      .map((o) => o.value)
      .filter((v) => v !== "__none__"),
  );

  const out: Record<string, LeadImportFieldValue | "__none__"> = {};
  for (const h of headers) {
    if (isIgnoredImportHeader(h)) continue;
    const canonical = suggested[h];
    if (
      canonical &&
      canonical !== "assigned_to" &&
      isKnownFieldValue(canonical, allowedValues)
    ) {
      out[h] = canonical;
    } else {
      out[h] = "__none__";
    }
  }
  return out;
}

/** API payload: only mapped columns. */
export function mappingToPayload(
  columnMapping: Record<string, LeadImportFieldValue | "__none__">,
): CsvColumnMapping {
  const payload: CsvColumnMapping = {};
  for (const [header, field] of Object.entries(columnMapping)) {
    if (
      field &&
      field !== "__none__" &&
      field !== "assigned_to" &&
      !isIgnoredImportHeader(header)
    ) {
      payload[header] = field;
    }
  }
  return payload;
}

export function validateColumnMapping(
  columnMapping: Record<string, LeadImportFieldValue | "__none__">,
): string | null {
  const mapped = Object.values(columnMapping).filter((v) => v && v !== "__none__");
  // First Name (or Full Name) + Company identify a lead; email is optional.
  const hasFirstName = mapped.includes("first_name") || mapped.includes("display_name");
  const hasCompany = mapped.includes("company");
  if (!hasFirstName && !hasCompany) {
    return "Map columns to First Name (or Full Name) and Company to import leads.";
  }
  if (!hasCompany) return "Map a column to Company to import leads.";
  if (!hasFirstName) return "Map a column to First Name (or Full Name) to import leads.";
  return null;
}

export function getSampleValues(
  header: string,
  sampleRows: Record<string, string>[],
  max = 2,
): string[] {
  const values: string[] = [];
  for (const row of sampleRows) {
    const v = (row[header] ?? "").trim();
    if (v && !values.includes(v)) {
      values.push(v);
      if (values.length >= max) break;
    }
  }
  return values;
}
