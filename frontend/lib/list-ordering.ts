export type SortDirection = "asc" | "desc";

export type SortOption = {
  value: string;
  label: string;
};

export type ParsedOrdering = {
  ordering: string;
  sortField: string;
  sortDirection: SortDirection;
};

export type ToggleOrderingOptions = {
  defaultOrdering?: string;
  /** Fields that sort descending on first column click */
  descFirstFields?: ReadonlySet<string> | readonly string[];
  /** Fields that sort ascending on first column click (overrides descFirstFields) */
  ascFirstFields?: ReadonlySet<string> | readonly string[];
  /** Default direction for a new column when not in desc/asc first lists */
  defaultNewFieldDirection?: SortDirection;
};

function toSet(
  values?: ReadonlySet<string> | readonly string[],
): ReadonlySet<string> | undefined {
  if (!values) return undefined;
  return values instanceof Set ? values : new Set(values);
}

export function parseOrdering(
  ordering: string | undefined | null,
  defaultOrdering = "-created_at",
): ParsedOrdering {
  const raw = (ordering || defaultOrdering).trim() || defaultOrdering;
  if (raw.startsWith("-")) {
    return {
      ordering: raw,
      sortField: raw.slice(1),
      sortDirection: "desc",
    };
  }
  return {
    ordering: raw,
    sortField: raw,
    sortDirection: "asc",
  };
}

function shouldDescFirst(
  field: string,
  options: ToggleOrderingOptions,
): boolean {
  const ascFirst = toSet(options.ascFirstFields);
  if (ascFirst?.has(field)) return false;

  const descFirst = toSet(options.descFirstFields);
  if (descFirst?.has(field)) return true;

  return (options.defaultNewFieldDirection ?? "asc") === "desc";
}

export function toggleOrdering(
  currentOrdering: string | undefined | null,
  field: string,
  options: ToggleOrderingOptions = {},
): string {
  const { sortField, sortDirection } = parseOrdering(
    currentOrdering,
    options.defaultOrdering,
  );

  if (sortField === field) {
    return sortDirection === "desc" ? field : `-${field}`;
  }

  return shouldDescFirst(field, options) ? `-${field}` : field;
}

const SORT_FIELD_LABELS: Record<string, string> = {
  display_name: "Name",
  name: "Name",
  title: "Budget",
  company: "Company",
  job_title: "Job title",
  email: "Email",
  phone: "Phone",
  status: "Status",
  source: "Source",
  event_interest_level: "Lead type",
  next_follow_up_date: "Follow-up",
  lead_score: "Score",
  captured_at: "Captured",
  created_at: "Created",
  updated_at: "Updated",
  start_time: "Meeting time",
  lead_name: "Lead",
  event_name: "Event",
  start_date: "Start date",
  actual_leads: "Leads",
  effective_allocated_budget: "Allocated",
  total_budget: "Allocated",
  total_spent: "Spent",
  total_committed: "Committed",
  amount: "Amount",
  spent_from: "Period",
  priority: "Priority",
  assignee: "Assignee",
  due_date: "Due date",
  consent_given: "Marketing consent",
  notes: "Notes",
  tags: "Tags",
  activations_attended: "Activities",
  pana_lifecycle_stage: "Lifecycle",
  assigned_to: "Assigned to",
  captured_by: "Created by",
  ip_country: "IP country",
  ip_state: "IP state",
  ip_city: "IP city",
  capture_ip: "Capture IP",
  country: "Country",
  state: "State",
  city: "City",
};

const TEXT_SORT_FIELDS = new Set([
  "display_name",
  "name",
  "title",
  "company",
  "job_title",
  "email",
  "phone",
  "status",
  "source",
  "event_interest_level",
  "lead_name",
  "event_name",
  "assignee",
  "notes",
  "tags",
  "activations_attended",
  "assigned_to",
  "captured_by",
  "ip_country",
  "ip_state",
  "ip_city",
  "capture_ip",
  "country",
  "state",
  "city",
]);

const NUMERIC_SORT_FIELDS = new Set([
  "lead_score",
  "amount",
  "actual_leads",
  "effective_allocated_budget",
  "total_budget",
  "total_spent",
  "total_committed",
  "priority",
]);

function humanizeSortField(field: string): string {
  // Leads table: custom fields sort as `cf.<name>`, UTM attribution as `attr.<key>`.
  const prefixed = /^(cf|attr)\.(.+)$/.exec(field);
  if (prefixed) {
    const words = prefixed[2].split("_").filter(Boolean);
    return words
      .map((w, i) =>
        w === "utm" ? "UTM" : i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w,
      )
      .join(" ");
  }
  return (
    SORT_FIELD_LABELS[field] ??
    field
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  );
}

/** Label for orderings set via column headers or API values not in a dropdown list. */
export function inferSortLabel(ordering: string): string {
  const { sortField, sortDirection } = parseOrdering(ordering, ordering);
  const name = humanizeSortField(sortField);

  if (sortField === "consent_given") {
    return sortDirection === "desc" ? `${name} (yes first)` : `${name} (no first)`;
  }
  if (sortField === "pana_lifecycle_stage") {
    return sortDirection === "asc"
      ? `${name} (Contact → Customer)`
      : `${name} (Customer → Contact)`;
  }
  if (TEXT_SORT_FIELDS.has(sortField) || /^(cf|attr)\./.test(sortField)) {
    return sortDirection === "asc" ? `${name} A–Z` : `${name} Z–A`;
  }
  if (NUMERIC_SORT_FIELDS.has(sortField)) {
    return sortDirection === "desc"
      ? `${name} (high → low)`
      : `${name} (low → high)`;
  }
  return sortDirection === "desc" ? `${name} (newest)` : `${name} (oldest)`;
}

export function getSortLabel(
  ordering: string | undefined | null,
  options: readonly SortOption[],
  fallback = "Sort",
): string {
  const raw = (ordering || "").trim();
  if (!raw) return fallback;
  return (
    options.find((option) => option.value === raw)?.label ??
    inferSortLabel(raw) ??
    fallback
  );
}

export function orderingFromFieldDirection(
  field: string,
  direction: SortDirection | null | undefined,
): string | undefined {
  if (!field || !direction) return undefined;
  return direction === "desc" ? `-${field}` : field;
}
