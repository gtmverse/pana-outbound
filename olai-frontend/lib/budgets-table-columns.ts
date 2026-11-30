import { parseOrdering, toggleOrdering } from "@/lib/list-ordering";
import { BUDGETS_TOGGLE_OPTIONS } from "@/lib/expenses-sort-options";

const SORT_HEADER_BUTTON =
  "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

const SORT_HEADER_BUTTON_RIGHT =
  "inline-flex w-full items-center justify-end rounded-md px-1 py-0.5 -mr-1 ml-auto hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export type BudgetTableColumnDef = {
  id: string;
  label: string;
  alwaysVisible?: boolean;
  defaultVisible?: boolean;
  sortField?: string | null;
  headClassName?: string;
  headerButtonClassName?: string;
  cellClassName?: string;
};

export const BUDGET_TABLE_COLUMNS: BudgetTableColumnDef[] = [
  {
    id: "name",
    label: "Budget",
    alwaysVisible: true,
    defaultVisible: true,
    sortField: "title",
    headClassName: "min-w-[12rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName: SORT_HEADER_BUTTON,
    cellClassName: "min-w-[12rem] max-w-[18rem] font-medium text-gray-900",
  },
  {
    id: "event",
    label: "Event",
    defaultVisible: true,
    headClassName: "min-w-[11rem] whitespace-nowrap text-gray-700 font-semibold",
    cellClassName: "min-w-[11rem] text-[#8061FF]",
  },
  {
    id: "allocated",
    label: "Allocated",
    defaultVisible: true,
    sortField: "total_budget",
    headClassName:
      "min-w-[8rem] whitespace-nowrap text-right text-gray-700 font-semibold",
    headerButtonClassName: SORT_HEADER_BUTTON_RIGHT,
    cellClassName: "text-right tabular-nums text-gray-900",
  },
  {
    id: "spent",
    label: "Spent",
    defaultVisible: true,
    sortField: "total_spent",
    headClassName:
      "min-w-[8rem] whitespace-nowrap text-right text-gray-700 font-semibold",
    headerButtonClassName: SORT_HEADER_BUTTON_RIGHT,
    cellClassName: "text-right tabular-nums text-gray-700",
  },
  {
    id: "committed",
    label: "Committed",
    defaultVisible: false,
    sortField: "total_committed",
    headClassName:
      "min-w-[8rem] whitespace-nowrap text-right text-gray-700 font-semibold",
    headerButtonClassName: SORT_HEADER_BUTTON_RIGHT,
    cellClassName: "text-right tabular-nums text-gray-700",
  },
  {
    id: "remaining",
    label: "Remaining",
    defaultVisible: false,
    headClassName:
      "min-w-[8rem] whitespace-nowrap text-right text-gray-700 font-semibold",
    cellClassName: "text-right tabular-nums text-gray-900",
  },
  {
    id: "utilization",
    label: "Utilization",
    defaultVisible: true,
    headClassName: "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    cellClassName: "min-w-[10rem]",
  },
  {
    id: "status",
    label: "Status",
    defaultVisible: true,
    headClassName:
      "min-w-[8.5rem] whitespace-nowrap px-2 text-gray-700 font-semibold",
    cellClassName: "min-w-[8.5rem] px-2",
  },
  {
    id: "created_by",
    label: "Created by",
    defaultVisible: false,
    headClassName: "min-w-[9rem] whitespace-nowrap text-gray-700 font-semibold",
    cellClassName: "text-gray-700",
  },
  {
    id: "created_at",
    label: "Created",
    defaultVisible: false,
    sortField: "created_at",
    headClassName: "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName: SORT_HEADER_BUTTON,
    cellClassName: "text-gray-700",
  },
];

const STORAGE_PREFIX = "budgets-table-columns:";

export type BudgetColumnState = {
  visibility: Record<string, boolean>;
  order: string[];
  labels?: Record<string, string>;
};

function defaultColumnState(): BudgetColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of BUDGET_TABLE_COLUMNS) {
    visibility[col.id] = col.alwaysVisible || col.defaultVisible !== false;
  }
  return {
    visibility,
    order: BUDGET_TABLE_COLUMNS.map((c) => c.id),
    labels: {},
  };
}

export function defaultBudgetColumnState(): BudgetColumnState {
  return defaultColumnState();
}

function normalizeLabels(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string" && value.trim()) {
      out[String(key)] = value.trim();
    }
  }
  return out;
}

export function loadBudgetColumnState(workspaceId: string): BudgetColumnState {
  if (typeof window === "undefined" || !workspaceId) {
    return defaultColumnState();
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return defaultColumnState();
    const parsed = JSON.parse(raw) as Partial<BudgetColumnState>;
    const defaults = defaultColumnState();
    const visibility = { ...defaults.visibility };
    if (parsed.visibility && typeof parsed.visibility === "object") {
      for (const col of BUDGET_TABLE_COLUMNS) {
        if (typeof parsed.visibility[col.id] === "boolean") {
          visibility[col.id] = parsed.visibility[col.id];
        }
      }
    }
    const known = new Set(BUDGET_TABLE_COLUMNS.map((c) => c.id));
    const order = Array.isArray(parsed.order)
      ? parsed.order.filter((id) => known.has(id))
      : [];
    for (const col of BUDGET_TABLE_COLUMNS) {
      if (visibility[col.id] && !order.includes(col.id)) {
        order.push(col.id);
      }
    }
    return {
      visibility,
      order,
      labels: normalizeLabels(parsed.labels),
    };
  } catch {
    return defaultColumnState();
  }
}

export function saveBudgetColumnState(
  workspaceId: string,
  state: BudgetColumnState,
): void {
  if (typeof window === "undefined" || !workspaceId) return;
  try {
    localStorage.setItem(
      `${STORAGE_PREFIX}${workspaceId}`,
      JSON.stringify({
        visibility: state.visibility,
        order: state.order,
        labels: normalizeLabels(state.labels),
      }),
    );
  } catch {
    // ignore quota errors
  }
}

export type BudgetTableColumnDefWithLabel = BudgetTableColumnDef & {
  originalLabel?: string;
};

export function buildVisibleBudgetColumns(
  visibility: Record<string, boolean>,
  order: string[],
  labels: Record<string, string> = {},
): BudgetTableColumnDefWithLabel[] {
  const byId = Object.fromEntries(BUDGET_TABLE_COLUMNS.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const result: BudgetTableColumnDefWithLabel[] = [];
  const withLabel = (col: BudgetTableColumnDef): BudgetTableColumnDefWithLabel => {
    const custom = labels[col.id];
    if (typeof custom === "string" && custom.trim() && custom.trim() !== col.label) {
      return { ...col, label: custom.trim(), originalLabel: col.label };
    }
    return col;
  };
  for (const id of order) {
    const col = byId[id];
    if (!col || !visibility[id] || seen.has(id)) continue;
    result.push(withLabel(col));
    seen.add(id);
  }
  for (const col of BUDGET_TABLE_COLUMNS) {
    if (visibility[col.id] && !seen.has(col.id)) {
      result.push(withLabel(col));
    }
  }
  return result;
}

export function toggleBudgetColumnVisibility(
  state: BudgetColumnState,
  columnId: string,
  visible: boolean,
): BudgetColumnState {
  const visibility = { ...state.visibility, [columnId]: visible };
  let order = Array.isArray(state.order) ? [...state.order] : [];
  if (visible) {
    if (!order.includes(columnId)) order.push(columnId);
  } else {
    order = order.filter((id) => id !== columnId);
  }
  return { ...state, visibility, order };
}

export function selectAllBudgetColumns(
  state: BudgetColumnState,
): BudgetColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of BUDGET_TABLE_COLUMNS) visibility[col.id] = true;
  const order = [
    ...state.order.filter((id) => visibility[id]),
    ...BUDGET_TABLE_COLUMNS.map((c) => c.id).filter(
      (id) => !state.order.includes(id),
    ),
  ];
  return { ...state, visibility, order };
}

export function deselectOptionalBudgetColumns(
  state: BudgetColumnState,
): BudgetColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of BUDGET_TABLE_COLUMNS) {
    visibility[col.id] = !!col.alwaysVisible;
  }
  const order = state.order.filter((id) => visibility[id]);
  for (const col of BUDGET_TABLE_COLUMNS) {
    if (visibility[col.id] && !order.includes(col.id)) order.push(col.id);
  }
  return { ...state, visibility, order };
}

export function parseBudgetOrdering(ordering: string | undefined): {
  field: string;
  desc: boolean;
} {
  const { sortField, sortDirection } = parseOrdering(
    ordering,
    BUDGETS_TOGGLE_OPTIONS.defaultOrdering,
  );
  return { field: sortField, desc: sortDirection === "desc" };
}

export function toggleBudgetOrdering(
  current: string | undefined,
  field: string,
): string {
  return toggleOrdering(current, field, BUDGETS_TOGGLE_OPTIONS);
}
