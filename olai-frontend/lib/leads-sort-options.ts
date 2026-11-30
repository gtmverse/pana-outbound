import type { SortOption } from "@/lib/list-ordering";

export const DEFAULT_LEADS_ORDERING = "-captured_at";

export const LEADS_DESC_FIRST_FIELDS = [
  "captured_at",
  "created_at",
  "updated_at",
  "lead_score",
] as const;

export const LEAD_SORT_OPTIONS: readonly SortOption[] = [
  { value: "-captured_at", label: "Captured (newest)" },
  { value: "captured_at", label: "Captured (oldest)" },
  { value: "display_name", label: "Name A–Z" },
  { value: "-display_name", label: "Name Z–A" },
  { value: "email", label: "Email A–Z" },
  { value: "-email", label: "Email Z–A" },
  { value: "phone", label: "Phone A–Z" },
  { value: "-phone", label: "Phone Z–A" },
  { value: "job_title", label: "Job title A–Z" },
  { value: "-job_title", label: "Job title Z–A" },
  { value: "-lead_score", label: "Score (high → low)" },
  { value: "lead_score", label: "Score (low → high)" },
  { value: "-created_at", label: "Created (newest)" },
  { value: "created_at", label: "Created (oldest)" },
  { value: "-updated_at", label: "Updated (newest)" },
  { value: "updated_at", label: "Updated (oldest)" },
  { value: "company", label: "Company A–Z" },
  { value: "-company", label: "Company Z–A" },
  { value: "status", label: "Status A–Z" },
  { value: "-status", label: "Status Z–A" },
  { value: "source", label: "Source A–Z" },
  { value: "-source", label: "Source Z–A" },
  { value: "event_interest_level", label: "Lead type A–Z" },
  { value: "-event_interest_level", label: "Lead type Z–A" },
  { value: "next_follow_up_date", label: "Follow-up (soonest)" },
  { value: "-next_follow_up_date", label: "Follow-up (latest)" },
];

/** Event-scoped lead lists use the same sort keys as the main leads table. */
export const EVENT_LEADS_SORT_OPTIONS = LEAD_SORT_OPTIONS;

export { getSortLabel as getLeadSortLabel } from "@/lib/list-ordering";
