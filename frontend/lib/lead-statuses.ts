export interface LeadStatusRecord {
  id: string;
  name: string;
  slug: string;
  color: string;
  order: number;
  is_default: boolean;
  is_active: boolean;
  is_system: boolean;
  lead_count?: number;
  created_by_name?: string | null;
  created_at?: string;
}

export const LEAD_STATUS_COLORS = [
  { name: "Blue", value: "#3B82F6" },
  { name: "Green", value: "#10B981" },
  { name: "Amber", value: "#F59E0B" },
  { name: "Violet", value: "#8B5CF6" },
  { name: "Red", value: "#EF4444" },
  { name: "Indigo", value: "#6366F1" },
  { name: "Pink", value: "#EC4899" },
  { name: "Teal", value: "#14B8A6" },
  { name: "Cyan", value: "#06B6D4" },
  { name: "Orange", value: "#F97316" },
];

export function leadStatusesList(
  data: { results?: LeadStatusRecord[] } | LeadStatusRecord[] | null | undefined,
): LeadStatusRecord[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  return data.results ?? [];
}

export function buildLeadStatusMap(
  statuses: LeadStatusRecord[],
): Map<string, LeadStatusRecord> {
  const map = new Map<string, LeadStatusRecord>();
  for (const s of statuses) {
    map.set(s.slug, s);
  }
  return map;
}

export function statusLabel(
  slug: string | null | undefined,
  map: Map<string, LeadStatusRecord>,
): string {
  if (!slug) return "—";
  const row = map.get(slug);
  if (row) return row.name;
  return slug.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Pill styles using configured color (falls back to neutral). */
export function statusPillClass(
  slug: string | null | undefined,
  map: Map<string, LeadStatusRecord>,
): { className: string; style?: Record<string, string> } {
  const row = slug ? map.get(slug) : undefined;
  if (row?.color) {
    return {
      className:
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize",
      style: {
        backgroundColor: `${row.color}22`,
        color: row.color,
        border: `1px solid ${row.color}44`,
      },
    };
  }
  return {
    className:
      "inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground capitalize",
  };
}
