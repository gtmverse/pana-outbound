import { buildLeadAttributionListColumns } from "@/lib/leadSource";
import { buildLeadLocationListColumns } from "@/lib/leadLocationColumns";
import { buildLeadCustomFieldColumns } from "@/lib/leads-table-custom-columns";
import type { CustomFieldDefinition } from "@/lib/formatCustomFieldDisplay";

export type EventLeadTableColumnDef = {
  id: string;
  label: string;
  alwaysVisible?: boolean;
  defaultVisible?: boolean;
  sortField?: string | null;
  columnGroup?: string;
  headClassName?: string;
  headerButtonClassName?: string;
  cellClassName?: string;
  customFieldName?: string;
  customFieldType?: string;
  customFieldOptions?: string[];
};

const HEADER_BUTTON_CLASS =
  "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export const EVENT_LEAD_TABLE_COLUMNS: EventLeadTableColumnDef[] = [
  {
    id: "name",
    label: "Name",
    alwaysVisible: true,
    defaultVisible: true,
    sortField: "display_name",
    headClassName: "min-w-[11rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "company",
    label: "Company",
    defaultVisible: true,
    sortField: "company",
    headClassName: "min-w-[12rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "job_title",
    label: "Job Title",
    defaultVisible: false,
    sortField: "job_title",
    headClassName: "min-w-[12rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "email",
    label: "Email",
    defaultVisible: true,
    sortField: "email",
    headClassName: "min-w-[15rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "phone",
    label: "Phone",
    defaultVisible: true,
    sortField: "phone",
    headClassName: "min-w-[10.5rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "linkedin_url",
    label: "LinkedIn",
    defaultVisible: true,
    sortField: "linkedin_url",
    headClassName: "min-w-[9.5rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "notes",
    label: "Notes",
    sortField: "notes",
    defaultVisible: true,
    headClassName:
      "w-[13rem] min-w-[13rem] max-w-[16rem] whitespace-nowrap px-2 font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "tags",
    label: "Tags",
    sortField: "tags",
    defaultVisible: false,
    headClassName: "min-w-[12rem] whitespace-nowrap px-2 font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "source",
    label: "Source",
    defaultVisible: true,
    sortField: "source",
    headClassName: "min-w-[7rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "activations_attended",
    label: "Activities",
    sortField: "activations_attended",
    defaultVisible: true,
    columnGroup: "attribution",
    headClassName: "min-w-[12rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "pana_lifecycle_stage",
    label: "Lifecycle",
    sortField: "pana_lifecycle_stage",
    defaultVisible: false,
    headClassName: "min-w-[8.5rem] whitespace-nowrap px-2 font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "status",
    label: "Status",
    defaultVisible: true,
    sortField: "status",
    headClassName: "min-w-[7.5rem] whitespace-nowrap px-2 font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "assigned_to",
    label: "Assigned to",
    sortField: "assigned_to",
    defaultVisible: true,
    columnGroup: "people",
    headClassName: "min-w-[10rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "captured_by",
    label: "Created by",
    sortField: "captured_by",
    defaultVisible: false,
    columnGroup: "people",
    headClassName: "min-w-[10rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  ...buildLeadAttributionListColumns(),
  ...buildLeadLocationListColumns(),
  {
    id: "captured_at",
    label: "Captured",
    defaultVisible: false,
    sortField: "captured_at",
    headClassName: "min-w-[10rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "created_at",
    label: "Created",
    defaultVisible: true,
    sortField: "created_at",
    headClassName: "min-w-[10rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
  {
    id: "updated_at",
    label: "Updated",
    defaultVisible: true,
    sortField: "updated_at",
    headClassName: "min-w-[10rem] whitespace-nowrap font-semibold text-gray-700",
    headerButtonClassName: HEADER_BUTTON_CLASS,
  },
];

export function buildEventLeadTableColumns(
  customFields: CustomFieldDefinition[] = [],
): EventLeadTableColumnDef[] {
  return [
    ...EVENT_LEAD_TABLE_COLUMNS,
    ...buildLeadCustomFieldColumns(customFields),
  ];
}

const STORAGE_PREFIX = "event-leads-table-columns:";

export type EventLeadColumnState = {
  visibility: Record<string, boolean>;
  order: string[];
  labels?: Record<string, string>;
};

export type EventLeadTableColumnDefWithLabel = EventLeadTableColumnDef & {
  originalLabel?: string;
};

function isVisibleByDefault(col: EventLeadTableColumnDef): boolean {
  return !!col.alwaysVisible || col.defaultVisible !== false;
}

export function defaultEventLeadColumnState(
  columns: EventLeadTableColumnDef[] = EVENT_LEAD_TABLE_COLUMNS,
): EventLeadColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of columns) {
    visibility[col.id] = isVisibleByDefault(col);
  }
  return {
    visibility,
    order: columns.filter((c) => visibility[c.id]).map((c) => c.id),
    labels: {},
  };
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

export function mergeEventLeadColumnState(
  state: EventLeadColumnState,
  columns: EventLeadTableColumnDef[],
): EventLeadColumnState {
  const visibility = { ...state.visibility };
  for (const col of columns) {
    if (typeof visibility[col.id] !== "boolean") {
      visibility[col.id] = isVisibleByDefault(col);
    }
    if (col.alwaysVisible) visibility[col.id] = true;
  }
  const known = new Set(columns.map((c) => c.id));
  const order = (Array.isArray(state.order) ? state.order : []).filter(
    (id) => known.has(id) && visibility[id],
  );
  for (const col of columns) {
    if (visibility[col.id] && !order.includes(col.id)) order.push(col.id);
  }
  const labels = normalizeLabels(state.labels);
  for (const key of Object.keys(labels)) {
    if (!known.has(key)) delete labels[key];
  }
  return { visibility, order, labels };
}

export function loadEventLeadColumnState(
  workspaceId: string,
  columns: EventLeadTableColumnDef[] = EVENT_LEAD_TABLE_COLUMNS,
): EventLeadColumnState {
  const defaults = defaultEventLeadColumnState(columns);
  if (typeof window === "undefined" || !workspaceId) return defaults;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<EventLeadColumnState>;
    return mergeEventLeadColumnState(
      {
        visibility:
          parsed.visibility && typeof parsed.visibility === "object"
            ? { ...defaults.visibility, ...parsed.visibility }
            : defaults.visibility,
        order: Array.isArray(parsed.order) ? parsed.order : defaults.order,
        labels: normalizeLabels(parsed.labels),
      },
      columns,
    );
  } catch {
    return defaults;
  }
}

export function saveEventLeadColumnState(
  workspaceId: string,
  state: EventLeadColumnState,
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

export function buildVisibleEventLeadColumns(
  columns: EventLeadTableColumnDef[],
  visibility: Record<string, boolean>,
  order: string[],
  labels: Record<string, string> = {},
): EventLeadTableColumnDefWithLabel[] {
  const byId = Object.fromEntries(columns.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const result: EventLeadTableColumnDefWithLabel[] = [];
  const withLabel = (
    col: EventLeadTableColumnDef,
  ): EventLeadTableColumnDefWithLabel => {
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
  for (const col of columns) {
    if ((visibility[col.id] || col.alwaysVisible) && !seen.has(col.id)) {
      result.push(withLabel(col));
    }
  }
  return result;
}

export function toggleEventLeadColumnVisibility(
  state: EventLeadColumnState,
  columnId: string,
  visible: boolean,
  columns: EventLeadTableColumnDef[],
): EventLeadColumnState {
  const col = columns.find((c) => c.id === columnId);
  if (col?.alwaysVisible && !visible) return state;
  const visibility = { ...state.visibility, [columnId]: visible };
  let order = Array.isArray(state.order) ? [...state.order] : [];
  if (visible) {
    if (!order.includes(columnId)) order.push(columnId);
  } else {
    order = order.filter((id) => id !== columnId);
  }
  return { ...state, visibility, order };
}

export function selectAllEventLeadColumns(
  state: EventLeadColumnState,
  columns: EventLeadTableColumnDef[],
): EventLeadColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of columns) visibility[col.id] = true;
  const order = [
    ...state.order.filter((id) => visibility[id]),
    ...columns.map((c) => c.id).filter((id) => !state.order.includes(id)),
  ];
  return { ...state, visibility, order };
}

export function deselectOptionalEventLeadColumns(
  state: EventLeadColumnState,
  columns: EventLeadTableColumnDef[],
): EventLeadColumnState {
  const visibility: Record<string, boolean> = {};
  for (const col of columns) visibility[col.id] = !!col.alwaysVisible;
  const order = state.order.filter((id) => visibility[id]);
  for (const col of columns) {
    if (visibility[col.id] && !order.includes(col.id)) order.push(col.id);
  }
  return { ...state, visibility, order };
}
