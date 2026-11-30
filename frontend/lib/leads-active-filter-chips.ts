import { LEAD_SOURCE_LABELS } from "@/lib/leadSource";
import { panaLifecycleLabel } from "@/lib/panaLifecycle";
import {
  leadCustomFieldFilterKey,
  type LeadCustomFieldFilterDefinition,
} from "@/lib/leads-custom-field-filters";

export type ActiveLeadFilterChip = {
  key: string;
  label: string;
  value: string;
  clearValue: string;
};

type BuildActiveLeadFilterChipsOptions = {
  filters: Record<string, string>;
  events?: Array<{ id: string; name?: string }>;
  teams?: Array<{ team_id: string; name?: string }>;
  statuses?: Array<{ slug: string; name?: string; label?: string }>;
  filterableCustomFields?: LeadCustomFieldFilterDefinition[];
  currentUserId?: string | null;
};

const FILTER_LABELS: Record<string, string> = {
  status: "Status",
  pana_lifecycle_stage: "Lifecycle",
  source: "Source",
  industry: "Industry",
  interest_level: "Interest",
  score_range: "Score",
  company_size: "Company size",
  annual_revenue: "Revenue",
  team_id: "Team",
  event_id: "Event",
  attendee_type: "Audience",
  assigned_to: "Assignee",
  created_from: "Captured from",
  created_to: "Captured to",
};

const SCORE_RANGE_LABELS: Record<string, string> = {
  hot: "Hot (marked hot or 70+)",
  high: "High (70+)",
  medium: "Medium (30–69)",
  low: "Low (<30)",
};

const ATTENDEE_TYPE_LABELS: Record<string, string> = {
  new: "New attendees",
  returning: "Returning attendees",
};

function formatFilterDate(value: string): string {
  const d = new Date(`${value}T12:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function humanizeValue(key: string, value: string, options: BuildActiveLeadFilterChipsOptions): string {
  const { events = [], teams = [], statuses = [], filterableCustomFields = [] } = options;

  if (key === "event_id") {
    const event = events.find((e) => String(e.id) === String(value));
    return event?.name?.trim() || "Selected event";
  }

  if (key === "team_id") {
    const team = teams.find((t) => String(t.team_id) === String(value));
    return team?.name?.trim() || "Selected team";
  }

  if (key === "status") {
    const status = statuses.find((s) => s.slug === value);
    return status?.name || status?.label || value.replace(/_/g, " ");
  }

  if (key === "pana_lifecycle_stage") {
    return panaLifecycleLabel(value);
  }

  if (key === "source") {
    return LEAD_SOURCE_LABELS[value] || value.replace(/_/g, " ");
  }

  if (key === "attendee_type") {
    return ATTENDEE_TYPE_LABELS[value] || value.replace(/_/g, " ");
  }

  if (key === "score_range") {
    return SCORE_RANGE_LABELS[value] || value;
  }

  if (key === "assigned_to") {
    if (value === "unassigned") return "Unassigned";
    if (value === "mine") return "Me";
    if (options.currentUserId && String(value) === String(options.currentUserId)) {
      return "Me";
    }
    return "Selected user";
  }

  if (key === "created_from" || key === "created_to") {
    return formatFilterDate(value);
  }

  if (key.startsWith("cf_")) {
    const fieldName = key.slice(3);
    const field = filterableCustomFields.find((f) => f.name === fieldName);
    return value;
  }

  return value.replace(/_/g, " ");
}

function filterLabel(key: string, options: BuildActiveLeadFilterChipsOptions): string {
  if (key.startsWith("cf_")) {
    const fieldName = key.slice(3);
    const field = options.filterableCustomFields?.find((f) => f.name === fieldName);
    return field?.label || fieldName.replace(/_/g, " ");
  }
  return FILTER_LABELS[key] || key.replace(/_/g, " ");
}

function clearValueForKey(key: string): string {
  if (key === "created_from" || key === "created_to") return "";
  return "all";
}

const HIDDEN_WHEN_EMPTY = new Set(["created_from", "created_to"]);

export function buildActiveLeadFilterChips(
  options: BuildActiveLeadFilterChipsOptions,
): ActiveLeadFilterChip[] {
  const chips: ActiveLeadFilterChip[] = [];

  for (const [key, rawValue] of Object.entries(options.filters)) {
    const value = String(rawValue ?? "").trim();
    if (!value || value === "all") continue;

    chips.push({
      key,
      label: filterLabel(key, options),
      value: humanizeValue(key, value, options),
      clearValue: clearValueForKey(key),
    });
  }

  return chips;
}

export function countActiveLeadFilterChips(filters: Record<string, string>): number {
  return buildActiveLeadFilterChips({ filters }).length;
}
