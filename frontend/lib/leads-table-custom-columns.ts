import type { CustomFieldDefinition } from "@/lib/formatCustomFieldDisplay";

export const LEAD_CUSTOM_FIELD_COLUMN_PREFIX = "custom:";

/** Sort key prefix for custom field columns (matches backend `cf.<name>`). */
export const LEAD_CUSTOM_FIELD_SORT_PREFIX = "cf.";

export type LeadCustomFieldColumnDef = {
  id: string;
  label: string;
  sortField: string;
  alwaysVisible: false;
  defaultVisible: false;
  columnGroup: "custom";
  customFieldName: string;
  customFieldType: string;
  customFieldOptions?: string[];
  headClassName: string;
  headerButtonClassName: string;
};

const HEAD_CLASS =
  "min-w-[9rem] max-w-[14rem] whitespace-nowrap text-gray-700 font-semibold";

export function leadCustomFieldColumnId(name: string): string {
  return `${LEAD_CUSTOM_FIELD_COLUMN_PREFIX}${name}`;
}

export function isLeadCustomFieldColumn(columnId: string): boolean {
  return columnId.startsWith(LEAD_CUSTOM_FIELD_COLUMN_PREFIX);
}

export function getLeadCustomFieldColumnName(columnId: string): string | null {
  if (!isLeadCustomFieldColumn(columnId)) return null;
  const name = columnId.slice(LEAD_CUSTOM_FIELD_COLUMN_PREFIX.length).trim();
  return name || null;
}

export function buildLeadCustomFieldColumns(
  fields: CustomFieldDefinition[] = [],
): LeadCustomFieldColumnDef[] {
  return fields
    .filter((f) => f.name && f.is_active !== false)
    .map((field) => ({
      id: leadCustomFieldColumnId(field.name),
      label: field.label || field.name,
      sortField: `${LEAD_CUSTOM_FIELD_SORT_PREFIX}${field.name}`,
      alwaysVisible: false as const,
      defaultVisible: false,
      columnGroup: "custom" as const,
      customFieldName: field.name,
      customFieldType: field.type,
      customFieldOptions: field.options,
      headClassName: HEAD_CLASS,
      headerButtonClassName: "inline-flex items-center px-1 py-0.5",
    }));
}
