import type { SortOption } from "@/lib/list-ordering";

export const DEFAULT_BUDGETS_ORDERING = "-created_at";

export const BUDGETS_TOGGLE_OPTIONS = {
  defaultOrdering: DEFAULT_BUDGETS_ORDERING,
  defaultNewFieldDirection: "desc" as const,
};

export const BUDGET_SORT_OPTIONS: readonly SortOption[] = [
  { value: "-created_at", label: "Created (newest)" },
  { value: "created_at", label: "Created (oldest)" },
  { value: "title", label: "Budget A–Z" },
  { value: "-title", label: "Budget Z–A" },
  { value: "-total_budget", label: "Allocated (high → low)" },
  { value: "total_budget", label: "Allocated (low → high)" },
  { value: "-total_spent", label: "Spent (high → low)" },
  { value: "total_spent", label: "Spent (low → high)" },
  { value: "-total_committed", label: "Committed (high → low)" },
  { value: "total_committed", label: "Committed (low → high)" },
];

export const DEFAULT_EXPENSES_ORDERING = "-created_at";

export const EXPENSES_TOGGLE_OPTIONS = {
  defaultOrdering: DEFAULT_EXPENSES_ORDERING,
  defaultNewFieldDirection: "asc" as const,
};

export const EXPENSE_SORT_OPTIONS: readonly SortOption[] = [
  { value: "name", label: "Name A–Z" },
  { value: "-name", label: "Name Z–A" },
  { value: "-amount", label: "Amount (high → low)" },
  { value: "amount", label: "Amount (low → high)" },
  { value: "status", label: "Status A–Z" },
  { value: "-status", label: "Status Z–A" },
  { value: "-spent_from", label: "Period (newest)" },
  { value: "spent_from", label: "Period (oldest)" },
];

export const EVENT_EXPENSES_SORT_OPTIONS: readonly SortOption[] = [
  { value: "name", label: "Name A–Z" },
  { value: "-name", label: "Name Z–A" },
  { value: "-amount", label: "Amount (high → low)" },
  { value: "amount", label: "Amount (low → high)" },
];

export const DEFAULT_EVENT_EXPENSES_ORDERING = "name";
