import type { SortOption } from "@/lib/list-ordering";

export const DEFAULT_EVENTS_ORDERING = "-created_at";

export const EVENTS_ASC_FIRST_FIELDS = ["name"] as const;

export const EVENTS_SORT_OPTIONS: readonly SortOption[] = [
  { value: "-created_at", label: "Created: newest" },
  { value: "created_at", label: "Created: oldest" },
  { value: "-start_date", label: "Start: latest" },
  { value: "start_date", label: "Start: earliest" },
  { value: "name", label: "Name: A–Z" },
  { value: "-name", label: "Name: Z–A" },
  { value: "-actual_leads", label: "Leads: high to low" },
  { value: "actual_leads", label: "Leads: low to high" },
  {
    value: "-effective_allocated_budget",
    label: "Allocated: high to low",
  },
  {
    value: "effective_allocated_budget",
    label: "Allocated: low to high",
  },
];
