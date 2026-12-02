export type DemoBookingTableColumnDef = {
  id: string;
  label: string;
  alwaysVisible?: boolean;
  defaultVisible?: boolean;
  sortField?: string | null;
  headClassName?: string;
  headerButtonClassName?: string;
  cellClassName?: string;
};

const HEADER_BUTTON_CLASS =
  "inline-flex items-center font-semibold text-gray-700 hover:text-gray-900";

export const DEMO_BOOKING_TABLE_COLUMNS: DemoBookingTableColumnDef[] = [
  {
    id: "lead",
    label: "Lead",
    alwaysVisible: true,
    defaultVisible: true,
    sortField: "lead_name",
    headClassName: "min-w-[11rem] whitespace-nowrap",
    headerButtonClassName: HEADER_BUTTON_CLASS,
    cellClassName: "whitespace-nowrap font-medium text-gray-900",
  },
  {
    id: "event",
    label: "Meeting",
    defaultVisible: true,
    sortField: "event_name",
    headClassName: "min-w-[14rem] max-w-[20rem]",
    headerButtonClassName: HEADER_BUTTON_CLASS,
    cellClassName: "min-w-[14rem] max-w-[20rem] text-gray-900",
  },
  {
    id: "demo_time",
    label: "Demo Time",
    defaultVisible: true,
    sortField: "start_time",
    headClassName: "min-w-[10rem] whitespace-nowrap",
    headerButtonClassName: HEADER_BUTTON_CLASS,
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "sales_rep",
    label: "Sales Rep",
    defaultVisible: true,
    sortField: "sales_rep",
    headClassName: "min-w-[16rem] whitespace-nowrap",
    headerButtonClassName: HEADER_BUTTON_CLASS,
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "source",
    label: "Source",
    defaultVisible: true,
    sortField: "source",
    headClassName: "min-w-[7.5rem] whitespace-nowrap",
    headerButtonClassName: HEADER_BUTTON_CLASS,
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "mode",
    label: "Mode",
    defaultVisible: true,
    sortField: "mode",
    headClassName: "min-w-[6.5rem] whitespace-nowrap",
    headerButtonClassName: HEADER_BUTTON_CLASS,
    cellClassName: "whitespace-nowrap text-gray-700",
  },
  {
    id: "status",
    label: "Status",
    defaultVisible: true,
    sortField: "status",
    headClassName: "min-w-[8rem] whitespace-nowrap",
    headerButtonClassName: HEADER_BUTTON_CLASS,
    cellClassName: "whitespace-nowrap",
  },
  {
    id: "notes",
    label: "Notes",
    defaultVisible: true,
    sortField: "notes",
    headClassName: "min-w-[10rem] max-w-[16rem] whitespace-nowrap",
    headerButtonClassName: HEADER_BUTTON_CLASS,
    cellClassName: "max-w-[16rem] text-gray-700",
  },
];

const STORAGE_PREFIX = "demo-bookings-table-columns:";

export type DemoBookingColumnState = {
  visibility: Record<string, boolean>;
  order: string[];
  labels?: Record<string, string>;
};

function defaultColumnState(): DemoBookingColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of DEMO_BOOKING_TABLE_COLUMNS) {
    visibility[col.id] = col.alwaysVisible || col.defaultVisible !== false;
  }
  return {
    visibility,
    order: DEMO_BOOKING_TABLE_COLUMNS.map((c) => c.id),
    labels: {},
  };
}

export function defaultDemoBookingColumnState(): DemoBookingColumnState {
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

export function loadDemoBookingColumnState(
  workspaceId: string,
): DemoBookingColumnState {
  if (typeof window === "undefined" || !workspaceId) {
    return defaultColumnState();
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return defaultColumnState();
    const parsed = JSON.parse(raw) as Partial<DemoBookingColumnState>;
    const defaults = defaultColumnState();
    const visibility = { ...defaults.visibility };
    if (parsed.visibility && typeof parsed.visibility === "object") {
      for (const col of DEMO_BOOKING_TABLE_COLUMNS) {
        if (typeof parsed.visibility[col.id] === "boolean") {
          visibility[col.id] = parsed.visibility[col.id];
        }
      }
    }
    const known = new Set(DEMO_BOOKING_TABLE_COLUMNS.map((c) => c.id));
    const order = Array.isArray(parsed.order)
      ? parsed.order.filter((id) => known.has(id))
      : [];
    for (const col of DEMO_BOOKING_TABLE_COLUMNS) {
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

export function saveDemoBookingColumnState(
  workspaceId: string,
  state: DemoBookingColumnState,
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

export type DemoBookingTableColumnDefWithLabel = DemoBookingTableColumnDef & {
  originalLabel?: string;
};

export function buildVisibleDemoBookingColumns(
  visibility: Record<string, boolean>,
  order: string[],
  labels: Record<string, string> = {},
): DemoBookingTableColumnDefWithLabel[] {
  const byId = Object.fromEntries(
    DEMO_BOOKING_TABLE_COLUMNS.map((c) => [c.id, c]),
  );
  const seen = new Set<string>();
  const result: DemoBookingTableColumnDefWithLabel[] = [];
  const withLabel = (
    col: DemoBookingTableColumnDef,
  ): DemoBookingTableColumnDefWithLabel => {
    const custom = labels[col.id];
    if (
      typeof custom === "string" &&
      custom.trim() &&
      custom.trim() !== col.label
    ) {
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
  for (const col of DEMO_BOOKING_TABLE_COLUMNS) {
    if (visibility[col.id] && !seen.has(col.id)) {
      result.push(withLabel(col));
    }
  }
  return result;
}

export function toggleDemoBookingColumnVisibility(
  state: DemoBookingColumnState,
  columnId: string,
  visible: boolean,
): DemoBookingColumnState {
  const visibility = { ...state.visibility, [columnId]: visible };
  let order = Array.isArray(state.order) ? [...state.order] : [];
  if (visible) {
    if (!order.includes(columnId)) order.push(columnId);
  } else {
    order = order.filter((id) => id !== columnId);
  }
  return { ...state, visibility, order };
}

export function selectAllDemoBookingColumns(
  state: DemoBookingColumnState,
): DemoBookingColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of DEMO_BOOKING_TABLE_COLUMNS) visibility[col.id] = true;
  const order = [
    ...state.order.filter((id) => visibility[id]),
    ...DEMO_BOOKING_TABLE_COLUMNS.map((c) => c.id).filter(
      (id) => !state.order.includes(id),
    ),
  ];
  return { ...state, visibility, order };
}

export function deselectOptionalDemoBookingColumns(
  state: DemoBookingColumnState,
): DemoBookingColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of DEMO_BOOKING_TABLE_COLUMNS) {
    visibility[col.id] = !!col.alwaysVisible;
  }
  const order = state.order.filter((id) => visibility[id]);
  for (const col of DEMO_BOOKING_TABLE_COLUMNS) {
    if (visibility[col.id] && !order.includes(col.id)) order.push(col.id);
  }
  return { ...state, visibility, order };
}
