import { EXPENSE_SORT_HEADER_BUTTON, EXPENSE_SORT_HEADER_BUTTON_RIGHT } from "@/lib/expenses-table-layout";

import { parseOrdering, toggleOrdering } from "@/lib/list-ordering";
import { EXPENSES_TOGGLE_OPTIONS } from "@/lib/expenses-sort-options";

export type ExpenseTableColumnDef = {
  id: string;
  label: string;
  alwaysVisible?: boolean;
  defaultVisible?: boolean;
  sortField?: string | null;
  headClassName?: string;
  headerButtonClassName?: string;
  cellClassName?: string;
};

export const EXPENSE_TABLE_COLUMNS: ExpenseTableColumnDef[] = [
  {
    id: "name",
    label: "Name",
    alwaysVisible: true,
    defaultVisible: true,
    sortField: "name",
    headClassName: "min-w-[12rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName: EXPENSE_SORT_HEADER_BUTTON,
    cellClassName: "max-w-[18rem] whitespace-nowrap font-medium text-gray-900",
  },
  {
    id: "category",
    label: "Category",
    defaultVisible: true,
    headClassName: "min-w-[7rem] whitespace-nowrap text-gray-700 font-semibold",
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "period",
    label: "Period",
    defaultVisible: true,
    sortField: "spent_from",
    headClassName: "min-w-[9rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName: EXPENSE_SORT_HEADER_BUTTON,
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "event",
    label: "Event",
    defaultVisible: true,
    headClassName: "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    cellClassName: "whitespace-nowrap",
  },
  {
    id: "status",
    label: "Status",
    defaultVisible: true,
    sortField: "status",
    headClassName: "min-w-[8.5rem] whitespace-nowrap px-2 text-gray-700 font-semibold",
    headerButtonClassName: EXPENSE_SORT_HEADER_BUTTON,
    cellClassName: "whitespace-nowrap px-2",
  },
  {
    id: "amount",
    label: "Amount",
    defaultVisible: true,
    sortField: "amount",
    headClassName:
      "min-w-[7rem] whitespace-nowrap pr-3 text-right text-gray-700 font-semibold",
    headerButtonClassName: EXPENSE_SORT_HEADER_BUTTON_RIGHT,
    cellClassName: "whitespace-nowrap text-right tabular-nums font-medium text-gray-900",
  },
  {
    id: "created_by",
    label: "Created by",
    defaultVisible: true,
    headClassName: "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    cellClassName: "whitespace-nowrap text-gray-700 max-w-[12rem]",
  },
  {
    id: "created_at",
    label: "Created",
    defaultVisible: true,
    sortField: "created_at",
    headClassName: "min-w-[8rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName: EXPENSE_SORT_HEADER_BUTTON,
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "updated_at",
    label: "Updated",
    defaultVisible: false,
    sortField: "updated_at",
    headClassName: "min-w-[8rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName: EXPENSE_SORT_HEADER_BUTTON,
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "approved_by",
    label: "Approved by",
    defaultVisible: true,
    headClassName: "min-w-[8rem] whitespace-nowrap text-gray-700 font-semibold",
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "approved_at",
    label: "Approved",
    defaultVisible: true,
    sortField: "approved_at",
    headClassName: "min-w-[8rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName: EXPENSE_SORT_HEADER_BUTTON,
    cellClassName: "whitespace-nowrap text-gray-700",
  },
];

const STORAGE_PREFIX = "expenses-table-columns:";

export type ExpenseColumnState = {
  visibility: Record<string, boolean>;
  order: string[];
  labels?: Record<string, string>;
};

function defaultColumnState(): ExpenseColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of EXPENSE_TABLE_COLUMNS) {
    visibility[col.id] = col.alwaysVisible || col.defaultVisible !== false;
  }
  return {
    visibility,
    order: EXPENSE_TABLE_COLUMNS.map((c) => c.id),
    labels: {},
  };
}

export function defaultExpenseColumnState(): ExpenseColumnState {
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

export function loadExpenseColumnState(workspaceId: string): ExpenseColumnState {
  if (typeof window === "undefined" || !workspaceId) {
    return defaultColumnState();
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return defaultColumnState();
    const parsed = JSON.parse(raw) as Partial<ExpenseColumnState>;
    const defaults = defaultColumnState();
    const visibility = { ...defaults.visibility };
    if (parsed.visibility && typeof parsed.visibility === "object") {
      for (const col of EXPENSE_TABLE_COLUMNS) {
        if (typeof parsed.visibility[col.id] === "boolean") {
          visibility[col.id] = parsed.visibility[col.id];
        }
      }
    }
    const known = new Set(EXPENSE_TABLE_COLUMNS.map((c) => c.id));
    const order = Array.isArray(parsed.order)
      ? parsed.order.filter((id) => known.has(id))
      : [];
    for (const col of EXPENSE_TABLE_COLUMNS) {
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

export function saveExpenseColumnState(
  workspaceId: string,
  state: ExpenseColumnState,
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

export type ExpenseTableColumnDefWithLabel = ExpenseTableColumnDef & {
  originalLabel?: string;
};

export function buildVisibleExpenseColumns(
  visibility: Record<string, boolean>,
  order: string[],
  labels: Record<string, string> = {},
): ExpenseTableColumnDefWithLabel[] {
  const byId = Object.fromEntries(EXPENSE_TABLE_COLUMNS.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const result: ExpenseTableColumnDefWithLabel[] = [];
  const withLabel = (col: ExpenseTableColumnDef): ExpenseTableColumnDefWithLabel => {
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
  for (const col of EXPENSE_TABLE_COLUMNS) {
    if (visibility[col.id] && !seen.has(col.id)) {
      result.push(withLabel(col));
    }
  }
  return result;
}

export function toggleExpenseColumnVisibility(
  state: ExpenseColumnState,
  columnId: string,
  visible: boolean,
): ExpenseColumnState {
  const visibility = { ...state.visibility, [columnId]: visible };
  let order = Array.isArray(state.order) ? [...state.order] : [];
  if (visible) {
    if (!order.includes(columnId)) order.push(columnId);
  } else {
    order = order.filter((id) => id !== columnId);
  }
  return { ...state, visibility, order };
}

export function selectAllExpenseColumns(
  state: ExpenseColumnState,
): ExpenseColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of EXPENSE_TABLE_COLUMNS) visibility[col.id] = true;
  const order = [
    ...state.order.filter((id) => visibility[id]),
    ...EXPENSE_TABLE_COLUMNS.map((c) => c.id).filter(
      (id) => !state.order.includes(id),
    ),
  ];
  return { ...state, visibility, order };
}

export function deselectOptionalExpenseColumns(
  state: ExpenseColumnState,
): ExpenseColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of EXPENSE_TABLE_COLUMNS) {
    visibility[col.id] = !!col.alwaysVisible;
  }
  const order = state.order.filter((id) => visibility[id]);
  for (const col of EXPENSE_TABLE_COLUMNS) {
    if (visibility[col.id] && !order.includes(col.id)) order.push(col.id);
  }
  return { ...state, visibility, order };
}


export function parseExpenseOrdering(ordering?: string): {
  sortField: string;
  sortDirection: "asc" | "desc";
} {
  const parsed = parseOrdering(
    ordering,
    EXPENSES_TOGGLE_OPTIONS.defaultOrdering,
  );
  return {
    sortField: parsed.sortField,
    sortDirection: parsed.sortDirection,
  };
}

export function toggleExpenseOrdering(
  currentOrdering: string | undefined,
  field: string,
): string {
  return toggleOrdering(currentOrdering, field, EXPENSES_TOGGLE_OPTIONS);
}
