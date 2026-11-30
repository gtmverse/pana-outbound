import { LEAD_FIELD_OPTIONS } from "@/components/forms/field-types";
import {
  CUSTOM_FIELD_MAPPING_PREFIX,
  customFieldMappingValue,
  isCustomFieldMapping,
  type LeadImportCustomFieldDefinition,
  type LeadImportFieldOption,
} from "@/lib/lead-import-fields";

export function buildFormLeadMappingOptions(
  customFields: LeadImportCustomFieldDefinition[] = [],
  existingMapping: Record<string, string> = {},
): LeadImportFieldOption[] {
  const standard: LeadImportFieldOption[] = LEAD_FIELD_OPTIONS.map((opt) => ({
    value: opt.value,
    label: opt.label,
    group: "standard",
  }));

  const activeCustom = customFields.filter((f) => f.is_active !== false);
  const custom: LeadImportFieldOption[] = activeCustom.map((field) => ({
    value: customFieldMappingValue(field.name),
    label: field.label,
    group: "custom",
  }));

  const known = new Set([...standard, ...custom].map((o) => o.value));
  const extras: LeadImportFieldOption[] = [];
  for (const value of Object.values(existingMapping)) {
    if (value && isCustomFieldMapping(value) && !known.has(value)) {
      extras.push({
        value,
        label: value.slice(CUSTOM_FIELD_MAPPING_PREFIX.length),
        group: "custom",
      });
    }
  }

  return [...standard, ...custom, ...extras];
}
