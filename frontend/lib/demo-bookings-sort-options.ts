import type { SortOption } from "@/lib/list-ordering";

export const DEFAULT_DEMO_BOOKINGS_ORDERING = "-start_time";

export const DEMO_BOOKINGS_DESC_FIRST_FIELDS = [
  "start_time",
  "created_at",
  "status",
] as const;

export const DEMO_BOOKINGS_SORT_OPTIONS: readonly SortOption[] = [
  { value: "-start_time", label: "Meeting time: newest" },
  { value: "start_time", label: "Meeting time: oldest" },
  { value: "lead_name", label: "Lead: A–Z" },
  { value: "-lead_name", label: "Lead: Z–A" },
  { value: "event_name", label: "Meeting: A–Z" },
  { value: "-event_name", label: "Meeting: Z–A" },
  { value: "status", label: "Status: A–Z" },
  { value: "-status", label: "Status: Z–A" },
  { value: "-created_at", label: "Created: newest" },
  { value: "created_at", label: "Created: oldest" },
];

export const LEAD_DEMOS_SORT_OPTIONS: readonly SortOption[] = [
  { value: "-start_time", label: "Meeting time: newest" },
  { value: "start_time", label: "Meeting time: oldest" },
  { value: "status", label: "Status: A–Z" },
  { value: "-status", label: "Status: Z–A" },
  { value: "event_name", label: "Meeting: A–Z" },
  { value: "-event_name", label: "Meeting: Z–A" },
];
