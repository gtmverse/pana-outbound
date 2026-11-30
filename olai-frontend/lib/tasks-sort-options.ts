import type { SortOption } from "@/lib/list-ordering";

export const DEFAULT_TASKS_ORDERING = "-created_at";

export const TASKS_SORT_OPTIONS: readonly SortOption[] = [
  { value: "title", label: "Title · A→Z" },
  { value: "-title", label: "Title · Z→A" },
  { value: "priority", label: "Priority · Asc" },
  { value: "-priority", label: "Priority · Desc" },
  { value: "status", label: "Status · Asc" },
  { value: "-status", label: "Status · Desc" },
  { value: "assignee", label: "Assignee · Asc" },
  { value: "-assignee", label: "Assignee · Desc" },
  { value: "due_date", label: "Due date · Asc" },
  { value: "-due_date", label: "Due date · Desc" },
  { value: "created_at", label: "Created · Oldest" },
  { value: "-created_at", label: "Created · Newest" },
];
