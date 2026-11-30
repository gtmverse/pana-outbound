/** Safe merge of Apollo enrich payloads into lead form state. */

export const LEAD_ENRICH_MERGE_FIELDS = [
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "display_name", label: "Display Name" },
  { key: "email", label: "Email" },
  { key: "company", label: "Company" },
  { key: "job_title", label: "Job Title" },
  { key: "website", label: "Website" },
  { key: "linkedin_url", label: "LinkedIn URL" },
  { key: "twitter_url", label: "Twitter URL" },
  { key: "facebook_url", label: "Facebook URL" },
  { key: "phone", label: "Phone" },
  { key: "country", label: "Country" },
  { key: "city", label: "City" },
  { key: "industry", label: "Industry" },
  { key: "employee_count", label: "Employee Count" },
  { key: "photo_url", label: "Profile Photo" },
] as const;

export type LeadEnrichMergeFieldKey =
  (typeof LEAD_ENRICH_MERGE_FIELDS)[number]["key"];

export type EnrichConflictResolution = "form" | "enrich";

export type EnrichFieldConflict = {
  key: LeadEnrichMergeFieldKey;
  label: string;
  formValue: string;
  enrichValue: string;
};

export type MergeEnrichResult = {
  updates: Partial<Record<LeadEnrichMergeFieldKey, unknown>>;
  filled: number;
  unchanged: number;
  conflicts: EnrichFieldConflict[];
};

export function hasEnrichValue(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0;
  }
  if (typeof value === "string") {
    return value.trim().length > 0;
  }
  return false;
}

export function normalizeEnrichComparable(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

export function valuesEquivalent(a: unknown, b: unknown): boolean {
  const left = normalizeEnrichComparable(a);
  const right = normalizeEnrichComparable(b);
  if (!left && !right) return true;
  return left.toLowerCase() === right.toLowerCase();
}

export function findEnrichConflicts(
  formData: Record<string, unknown>,
  enriched: Record<string, unknown>,
): EnrichFieldConflict[] {
  const conflicts: EnrichFieldConflict[] = [];

  for (const { key, label } of LEAD_ENRICH_MERGE_FIELDS) {
    const formValue = normalizeEnrichComparable(formData[key]);
    const enrichValue = normalizeEnrichComparable(enriched[key]);

    if (!formValue || !enrichValue) continue;
    if (valuesEquivalent(formValue, enrichValue)) continue;

    conflicts.push({ key, label, formValue, enrichValue });
  }

  return conflicts;
}

export function mergeEnrichFields(
  formData: Record<string, unknown>,
  enriched: Record<string, unknown>,
  conflictResolutions?: Partial<
    Record<LeadEnrichMergeFieldKey, EnrichConflictResolution>
  >,
): MergeEnrichResult {
  const updates: Partial<Record<LeadEnrichMergeFieldKey, unknown>> = {};
  const conflicts: EnrichFieldConflict[] = [];
  let filled = 0;
  let unchanged = 0;

  for (const { key, label } of LEAD_ENRICH_MERGE_FIELDS) {
    const existing = formData[key];
    const incoming = enriched[key];
    const formHasValue = hasEnrichValue(existing);
    const enrichHasValue = hasEnrichValue(incoming);

    if (!enrichHasValue) {
      unchanged += 1;
      continue;
    }

    if (!formHasValue) {
      updates[key] = incoming;
      filled += 1;
      continue;
    }

    if (valuesEquivalent(existing, incoming)) {
      unchanged += 1;
      continue;
    }

    const conflict: EnrichFieldConflict = {
      key,
      label,
      formValue: normalizeEnrichComparable(existing),
      enrichValue: normalizeEnrichComparable(incoming),
    };
    conflicts.push(conflict);

    const resolution = conflictResolutions?.[key] ?? "form";
    if (resolution === "enrich") {
      updates[key] = incoming;
      filled += 1;
    } else {
      unchanged += 1;
    }
  }

  return { updates, filled, unchanged, conflicts };
}
