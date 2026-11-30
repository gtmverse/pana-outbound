/** Leads listing table views — pure helpers (used with WorkspaceMembership.ui_preferences.listings[LEADS_LISTING_KEY]). */
import { endOfMonth, format, startOfMonth, startOfWeek } from "date-fns";

import {
  areListingViewSnapshotsEqual,
  buildListingViewSnapshot,
} from "@/lib/listing-view-state";

export const DEFAULT_LEADS_VIEW_ID = "__default__";
/** Display label for the built-in “all rows” table view (toolbar + dropdown). */
export const DEFAULT_LEADS_VIEW_LABEL = "All Leads";

export const PREDEFINED_LEADS_VIEW_IDS = {
  ALL: DEFAULT_LEADS_VIEW_ID,
  NEW_THIS_WEEK: "__preset_new_this_week__",
  THIS_MONTH: "__preset_this_month__",
  MY_LEADS: "__preset_my_leads__",
  HOT_LEADS: "__preset_hot_leads__",
  SCANNED_LEADS: "__preset_scanned_leads__",
  UNASSIGNED: "__preset_unassigned__",
};

/** Product-defined views shown for every workspace member (not user-editable). */
export const PREDEFINED_LEADS_VIEWS = [
  { id: PREDEFINED_LEADS_VIEW_IDS.ALL, title: "All Leads" },
  { id: PREDEFINED_LEADS_VIEW_IDS.NEW_THIS_WEEK, title: "New This Week" },
  { id: PREDEFINED_LEADS_VIEW_IDS.THIS_MONTH, title: "This Month" },
  { id: PREDEFINED_LEADS_VIEW_IDS.MY_LEADS, title: "My Leads" },
  { id: PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS, title: "Hot Leads" },
  { id: PREDEFINED_LEADS_VIEW_IDS.SCANNED_LEADS, title: "Scanned Leads" },
  { id: PREDEFINED_LEADS_VIEW_IDS.UNASSIGNED, title: "Unassigned Leads" },
];

const PREDEFINED_LEADS_VIEW_ID_SET = new Set(
  PREDEFINED_LEADS_VIEWS.map((view) => view.id),
);

/** Base filter object shape for leads list URL/API (use "all" / "" for unset). */
export const LEADS_FILTER_DEFAULTS = {
  status: "all",
  pana_lifecycle_stage: "all",
  source: "all",
  industry: "all",
  interest_level: "all",
  score_range: "all",
  company_size: "all",
  annual_revenue: "all",
  team_id: "all",
  event_id: "all",
  attendee_type: "all",
  assigned_to: "all",
  created_from: "",
  created_to: "",
  /** ConditionFilterBar tokens (`flt` query params). */
  flt: [],
};

/** Per-view visible column order (non-default predefined views only). */
export const PREDEFINED_LEADS_VIEW_COLUMNS = {
  [PREDEFINED_LEADS_VIEW_IDS.NEW_THIS_WEEK]: [
    "name",
    "company",
    "email",
    "event_name",
    "pana_lifecycle_stage",
    "status",
    "event_interest_level",
    "next_follow_up_date",
    "source",
    "captured_at",
    "updated_at",
  ],
  [PREDEFINED_LEADS_VIEW_IDS.THIS_MONTH]: [
    "name",
    "company",
    "email",
    "event_name",
    "pana_lifecycle_stage",
    "status",
    "event_interest_level",
    "next_follow_up_date",
    "source",
    "captured_at",
    "updated_at",
  ],
  [PREDEFINED_LEADS_VIEW_IDS.MY_LEADS]: [
    "name",
    "company",
    "email",
    "event_name",
    "pana_lifecycle_stage",
    "status",
    "event_interest_level",
    "next_follow_up_date",
    "assigned_to",
    "captured_by",
    "lead_score",
    "captured_at",
    "updated_at",
  ],
  [PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS]: [
    "name",
    "company",
    "email",
    "event_name",
    "pana_lifecycle_stage",
    "status",
    "event_interest_level",
    "next_follow_up_date",
    "lead_score",
    "assigned_to",
    "source",
    "captured_at",
  ],
  [PREDEFINED_LEADS_VIEW_IDS.SCANNED_LEADS]: [
    "name",
    "company",
    "email",
    "event_name",
    "pana_lifecycle_stage",
    "status",
    "event_interest_level",
    "next_follow_up_date",
    "source",
    "assigned_to",
    "captured_by",
    "captured_at",
  ],
  [PREDEFINED_LEADS_VIEW_IDS.UNASSIGNED]: [
    "name",
    "company",
    "email",
    "event_name",
    "pana_lifecycle_stage",
    "status",
    "event_interest_level",
    "next_follow_up_date",
    "assigned_to",
    "source",
    "captured_by",
    "captured_at",
    "updated_at",
  ],
};

export function getPredefinedLeadsViewColumnOrder(viewId) {
  return PREDEFINED_LEADS_VIEW_COLUMNS[viewId] || null;
}

export function isPredefinedLeadsViewId(viewId) {
  return PREDEFINED_LEADS_VIEW_ID_SET.has(viewId);
}

export function isDynamicPredefinedLeadsViewId(viewId) {
  return (
    viewId === PREDEFINED_LEADS_VIEW_IDS.NEW_THIS_WEEK ||
    viewId === PREDEFINED_LEADS_VIEW_IDS.THIS_MONTH
  );
}

export function getPredefinedLeadsViewTitle(viewId) {
  return (
    PREDEFINED_LEADS_VIEWS.find((view) => view.id === viewId)?.title || null
  );
}

function startOfCurrentWeekIso(referenceDate = new Date()) {
  return format(startOfWeek(referenceDate, { weekStartsOn: 1 }), "yyyy-MM-dd");
}

function currentMonthRangeIso(referenceDate = new Date()) {
  return {
    created_from: format(startOfMonth(referenceDate), "yyyy-MM-dd"),
    created_to: format(endOfMonth(referenceDate), "yyyy-MM-dd"),
  };
}

/**
 * Resolve API/URL filters for a predefined view.
 * @param {string} viewId
 * @param {{ userId?: string | null, referenceDate?: Date }} [context]
 */
export function resolvePredefinedLeadsViewFilters(viewId, context = {}) {
  const { userId = null, referenceDate = new Date() } = context;
  const base = { ...LEADS_FILTER_DEFAULTS };

  switch (viewId) {
    case PREDEFINED_LEADS_VIEW_IDS.ALL:
      return base;
    case PREDEFINED_LEADS_VIEW_IDS.NEW_THIS_WEEK:
      return {
        ...base,
        created_from: startOfCurrentWeekIso(referenceDate),
      };
    case PREDEFINED_LEADS_VIEW_IDS.THIS_MONTH:
      return {
        ...base,
        ...currentMonthRangeIso(referenceDate),
      };
    case PREDEFINED_LEADS_VIEW_IDS.MY_LEADS:
      return {
        ...base,
        assigned_to: "mine",
      };
    case PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS:
      return {
        ...base,
        score_range: "hot",
      };
    case PREDEFINED_LEADS_VIEW_IDS.SCANNED_LEADS:
      return {
        ...base,
        source: "scanned",
      };
    case PREDEFINED_LEADS_VIEW_IDS.UNASSIGNED:
      return {
        ...base,
        assigned_to: "unassigned",
      };
    default:
      return base;
  }
}

export function getDefaultLeadsColumnVisibility(columns) {
  return columns.reduce((acc, col) => {
    acc[col.id] = col.defaultVisible;
    return acc;
  }, {});
}

export function mergeLeadsColumnVisibility(saved, defaults) {
  const out = { ...defaults };
  if (!saved || typeof saved !== "object") {
    out.name = true;
    return out;
  }
  for (const key of Object.keys(defaults)) {
    if (
      Object.prototype.hasOwnProperty.call(saved, key) &&
      typeof saved[key] === "boolean"
    ) {
      out[key] = saved[key];
    }
  }
  out.name = true;
  return out;
}

export function visibilityFromOrder(order, columns) {
  const set = new Set(order || []);
  const vis = {};
  for (const c of columns) {
    vis[c.id] = !!c.alwaysVisible || set.has(c.id);
  }
  return vis;
}

/** Visible columns in definition order (fallback when no explicit order). */
export function displayOrderFromVisibility(visibility, columns) {
  return columns.map((c) => c.id).filter((id) => visibility[id]);
}

function placeEventColumnAfterPhone(order) {
  if (!order.includes("event_name") || !order.includes("phone")) {
    return order;
  }
  const next = order.filter((id) => id !== "event_name");
  const phoneIdx = next.indexOf("phone");
  if (phoneIdx === -1) {
    return order;
  }
  next.splice(phoneIdx + 1, 0, "event_name");
  return next;
}

/** Place Notes after Phone (or Email/Company) when it was missing from a saved order. */
function placeNotesColumnEarly(order) {
  if (!order.includes("notes")) return order;
  const next = order.filter((id) => id !== "notes");
  const anchors = ["phone", "email", "company", "name"];
  for (const anchor of anchors) {
    const idx = next.indexOf(anchor);
    if (idx !== -1) {
      next.splice(idx + 1, 0, "notes");
      return next;
    }
  }
  next.splice(Math.min(4, next.length), 0, "notes");
  return next;
}

/** Keep order, drop invisible / unknown ids; append any visible ids missing from order. */
export function normalizeColumnOrder(order, visibility, columns) {
  const priorOrder = order || [];
  const notesWasInOrder = priorOrder.includes("notes");
  // Notes auto-appended at the end on first intro — migrate that once to after Phone.
  const notesWasTrailing =
    notesWasInOrder && priorOrder[priorOrder.length - 1] === "notes";
  const seen = new Set();
  const out = [];
  for (const id of priorOrder) {
    if (!columns.some((c) => c.id === id)) continue;
    if (!visibility[id]) continue;
    out.push(id);
    seen.add(id);
  }
  for (const c of columns) {
    if (visibility[c.id] && !seen.has(c.id)) {
      out.push(c.id);
      seen.add(c.id);
    }
  }
  let next = placeEventColumnAfterPhone(out);
  if (visibility.notes && (!notesWasInOrder || notesWasTrailing)) {
    next = placeNotesColumnEarly(next);
  }
  return next;
}

export function buildVisibleColumnsOrdered(
  columnDisplayOrder,
  columnVisibility,
  columns,
  columnLabels = {},
) {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const out = [];
  const seen = new Set();
  const labels =
    columnLabels && typeof columnLabels === "object" ? columnLabels : {};
  const withLabel = (col) => {
    const custom = labels[col.id];
    if (typeof custom === "string" && custom.trim()) {
      const trimmed = custom.trim();
      if (trimmed !== col.label) {
        return { ...col, label: trimmed, originalLabel: col.label };
      }
    }
    return col;
  };
  for (const id of columnDisplayOrder || []) {
    const col = byId.get(id);
    if (!col || !columnVisibility[id]) continue;
    out.push(withLabel(col));
    seen.add(id);
  }
  for (const c of columns) {
    if (columnVisibility[c.id] && !seen.has(c.id)) {
      out.push(withLabel(c));
      seen.add(c.id);
    }
  }
  return out;
}

/**
 * Normalize API/local payload into leads listing state.
 * @param {object|null|undefined} raw — listings.leads
 */
export function normalizeLeadsListingState(raw, columns) {
  const defaults = getDefaultLeadsColumnVisibility(columns);
  const views = Array.isArray(raw?.views)
    ? raw.views.map((v) => ({
        id: String(v.id),
        title: String(v.title ?? ""),
        description: v.description ? String(v.description) : undefined,
        order: Array.isArray(v.order) ? v.order.map(String) : [],
        columnLabels:
          v.columnLabels && typeof v.columnLabels === "object" && !Array.isArray(v.columnLabels)
            ? Object.fromEntries(
                Object.entries(v.columnLabels)
                  .filter(([, label]) => typeof label === "string" && label.trim())
                  .map(([key, label]) => [String(key), String(label).trim()]),
              )
            : {},
        filters: v.filters && typeof v.filters === "object" ? { ...v.filters } : undefined,
        search: typeof v.search === "string" ? v.search : undefined,
        ordering: typeof v.ordering === "string" ? v.ordering : undefined,
        createdAt: v.createdAt ? String(v.createdAt) : undefined,
      }))
    : [];

  let defaultOverrides = null;
  if (raw?.defaultOverrides && typeof raw.defaultOverrides === "object") {
    const vis = raw.defaultOverrides.visibility;
    const ord = raw.defaultOverrides.order;
    const labels = raw.defaultOverrides.columnLabels;
    if (vis && typeof vis === "object") {
      defaultOverrides = {
        visibility: mergeLeadsColumnVisibility(vis, defaults),
        order: Array.isArray(ord) ? ord.map(String) : displayOrderFromVisibility(
            mergeLeadsColumnVisibility(vis, defaults),
            columns,
          ),
        columnLabels:
          labels && typeof labels === "object" && !Array.isArray(labels)
            ? Object.fromEntries(
                Object.entries(labels)
                  .filter(([, label]) => typeof label === "string" && label.trim())
                  .map(([key, label]) => [String(key), String(label).trim()]),
              )
            : {},
      };
    }
  }

  const activeViewId =
    raw?.activeViewId && typeof raw.activeViewId === "string"
      ? raw.activeViewId
      : DEFAULT_LEADS_VIEW_ID;

  return { activeViewId, views, defaultOverrides };
}

export function emptyLeadsListingState() {
  return {
    activeViewId: DEFAULT_LEADS_VIEW_ID,
    views: [],
    defaultOverrides: null,
  };
}

function withPreservedColumnLabels(overrides, previousOverrides) {
  const labels =
    previousOverrides?.columnLabels &&
    typeof previousOverrides.columnLabels === "object"
      ? { ...previousOverrides.columnLabels }
      : {};
  return {
    ...overrides,
    columnLabels: overrides.columnLabels
      ? { ...overrides.columnLabels }
      : labels,
  };
}

/** Persist All Leads column layout (visibility / order / labels) into defaultOverrides. */
export function saveDefaultLeadsColumnOverrides(
  leadsUi,
  { visibility, order, columnLabels },
  columns,
) {
  const defaults = getDefaultLeadsColumnVisibility(columns);
  const vis = mergeLeadsColumnVisibility(visibility || {}, defaults);
  for (const c of columns) {
    if (c.alwaysVisible) vis[c.id] = true;
  }
  const nextOrder = normalizeColumnOrder(order || [], vis, columns);
  const labels =
    columnLabels && typeof columnLabels === "object"
      ? Object.fromEntries(
          Object.entries(columnLabels).filter(
            ([, label]) => typeof label === "string" && String(label).trim(),
          ),
        )
      : {};
  return {
    ...leadsUi,
    activeViewId: DEFAULT_LEADS_VIEW_ID,
    defaultOverrides: {
      visibility: vis,
      order: nextOrder,
      columnLabels: labels,
    },
  };
}

/** Hydrate React column state from leads listing blob. */
export function deriveLeadsColumnState(leadsUi, columns) {
  const defaults = getDefaultLeadsColumnVisibility(columns);
  const wid = leadsUi.activeViewId || DEFAULT_LEADS_VIEW_ID;

  if (wid === DEFAULT_LEADS_VIEW_ID || isPredefinedLeadsViewId(wid)) {
    const useDefaultOverrides = wid === DEFAULT_LEADS_VIEW_ID;
    const presetOrder = !useDefaultOverrides
      ? getPredefinedLeadsViewColumnOrder(wid)
      : null;

    if (presetOrder?.length) {
      const vis = visibilityFromOrder(presetOrder, columns);
      for (const c of columns) {
        if (c.alwaysVisible) vis[c.id] = true;
      }
      const order = normalizeColumnOrder(presetOrder, vis, columns);
      return {
        columnVisibility: vis,
        columnDisplayOrder: order,
        columnLabels: {},
        savedViews: leadsUi.views || [],
        activeViewId: wid,
      };
    }

    const vis = useDefaultOverrides && leadsUi.defaultOverrides?.visibility
      ? mergeLeadsColumnVisibility(leadsUi.defaultOverrides.visibility, defaults)
      : { ...defaults };
    for (const c of columns) {
      if (c.alwaysVisible) vis[c.id] = true;
    }
    let order =
      useDefaultOverrides && leadsUi.defaultOverrides?.order?.length
        ? leadsUi.defaultOverrides.order
        : null;
    if (!order?.length) {
      order = displayOrderFromVisibility(vis, columns);
    } else {
      order = normalizeColumnOrder(order, vis, columns);
    }
    return {
      columnVisibility: vis,
      columnDisplayOrder: order,
      columnLabels:
        useDefaultOverrides && leadsUi.defaultOverrides?.columnLabels
          ? { ...leadsUi.defaultOverrides.columnLabels }
          : {},
      savedViews: leadsUi.views || [],
      activeViewId: wid,
    };
  }

  const view = (leadsUi.views || []).find((v) => v.id === wid);
  if (!view) {
    return deriveLeadsColumnState(
      { ...leadsUi, activeViewId: DEFAULT_LEADS_VIEW_ID },
      columns,
    );
  }
  const vis = visibilityFromOrder(view.order, columns);
  const order = normalizeColumnOrder(view.order, vis, columns);
  return {
    columnVisibility: vis,
    columnDisplayOrder: order,
    columnLabels: view.columnLabels ? { ...view.columnLabels } : {},
    savedViews: leadsUi.views || [],
    activeViewId: wid,
  };
}

function normalizeLeadsSnapshotFilters(filters) {
  const merged = {
    ...LEADS_FILTER_DEFAULTS,
    ...(filters && typeof filters === "object" && !Array.isArray(filters)
      ? filters
      : {}),
  };
  merged.flt = Array.isArray(merged.flt) ? merged.flt.map(String) : [];
  return merged;
}

export function buildLeadsTableSnapshot({
  filters,
  search,
  ordering,
  columnDisplayOrder,
  columnVisibility,
  columnLabels,
  columns,
}) {
  const safeFilters = normalizeLeadsSnapshotFilters(filters);
  const vis =
    columnVisibility && typeof columnVisibility === "object"
      ? { ...columnVisibility }
      : getDefaultLeadsColumnVisibility(columns);
  const order = normalizeColumnOrder(columnDisplayOrder || [], vis, columns);
  return buildListingViewSnapshot({
    filters: safeFilters,
    search,
    ordering,
    order,
    columnLabels,
  });
}

export function getActiveLeadsViewSnapshot(
  leadsUi,
  columns,
  defaultSnapshot = {},
  context = {},
) {
  const activeId = leadsUi?.activeViewId || DEFAULT_LEADS_VIEW_ID;
  if (isPredefinedLeadsViewId(activeId)) {
    const state = deriveLeadsColumnState(leadsUi, columns);
    return buildLeadsTableSnapshot({
      filters: resolvePredefinedLeadsViewFilters(activeId, context),
      search: defaultSnapshot.search || "",
      ordering: defaultSnapshot.ordering || "",
      columnDisplayOrder: state.columnDisplayOrder,
      columnVisibility: state.columnVisibility,
      columnLabels: state.columnLabels,
      columns,
    });
  }

  const view = (leadsUi?.views || []).find((v) => v.id === activeId);
  if (!view) {
    return getActiveLeadsViewSnapshot(
      { ...leadsUi, activeViewId: DEFAULT_LEADS_VIEW_ID },
      columns,
      defaultSnapshot,
      context,
    );
  }
  const vis = visibilityFromOrder(view.order, columns);
  return buildLeadsTableSnapshot({
    filters: normalizeLeadsSnapshotFilters(
      view.filters || defaultSnapshot.filters || {},
    ),
    search:
      typeof view.search === "string"
        ? view.search
        : (defaultSnapshot.search ?? ""),
    ordering:
      typeof view.ordering === "string"
        ? view.ordering
        : (defaultSnapshot.ordering ?? ""),
    columnDisplayOrder: view.order || [],
    columnVisibility: vis,
    columnLabels: view.columnLabels || {},
    columns,
  });
}

export function areLeadsTableSnapshotsEqual(a, b) {
  return areListingViewSnapshotsEqual(a, b);
}

export function createLeadsViewConfigFromSnapshot(config = {}, snapshot = {}) {
  return {
    title: (config.title || "").trim(),
    description: config.description?.trim() || undefined,
    columns: Array.isArray(snapshot.order) ? [...snapshot.order] : [],
    order: Array.isArray(snapshot.order) ? [...snapshot.order] : [],
    columnLabels:
      snapshot.columnLabels && typeof snapshot.columnLabels === "object"
        ? { ...snapshot.columnLabels }
        : {},
    filters:
      snapshot.filters &&
      typeof snapshot.filters === "object" &&
      !Array.isArray(snapshot.filters)
        ? { ...snapshot.filters }
        : {},
    search: typeof snapshot.search === "string" ? snapshot.search : "",
    ordering: typeof snapshot.ordering === "string" ? snapshot.ordering : "",
  };
}

export function migrateLocalStorageToLeadsListing(workspaceId, columns) {
  const v1Key = `leadsTableViewsV1:${workspaceId}`;
  const legKey = `leadsTableColumnVisibility:${workspaceId}`;
  try {
    const v1raw = localStorage.getItem(v1Key);
    if (v1raw) {
      const parsed = JSON.parse(v1raw);
      const n = normalizeLeadsListingState(parsed, columns);
      if (!isLeadsListingEmpty(n)) {
        localStorage.removeItem(v1Key);
        try {
          localStorage.removeItem(legKey);
        } catch {
          /* ignore */
        }
        return n;
      }
      localStorage.removeItem(v1Key);
    }
  } catch {
    try {
      localStorage.removeItem(v1Key);
    } catch {
      /* ignore */
    }
  }
  try {
    const leg = localStorage.getItem(legKey);
    if (!leg) return null;
    const saved = JSON.parse(leg);
    const defaults = getDefaultLeadsColumnVisibility(columns);
    const vis = mergeLeadsColumnVisibility(saved, defaults);
    const order = displayOrderFromVisibility(vis, columns);
    localStorage.removeItem(legKey);
    return {
      activeViewId: DEFAULT_LEADS_VIEW_ID,
      views: [],
      defaultOverrides: { visibility: vis, order },
    };
  } catch {
    return null;
  }
}

/**
 * ui_preferences.listings key holding Pana Olai's saved lead views. Pana Outbound
 * keeps `listings.leads`; a separate key stops views saved, renamed or deleted
 * in one product from changing the other.
 */
export const LEADS_LISTING_KEY = "olai_leads";

/** Key both products shared before Olai had its own. */
const SHARED_LEADS_LISTING_KEY = "leads";

/**
 * This product's saved lead views from a ui_preferences payload.
 *
 * The first time Olai has none of its own, the views from the shared key are
 * copied (`seeded: true`) so nobody loses views they made before the split; the
 * caller saves the copy, and from then on the two products are independent.
 */
export function leadsListingFromPreferences(uiPreferences) {
  const listings = uiPreferences?.listings || {};
  const own = listings[LEADS_LISTING_KEY];
  if (own !== undefined && own !== null) {
    return { raw: own, seeded: false };
  }
  const shared = listings[SHARED_LEADS_LISTING_KEY];
  if (isLeadsListingEmpty(shared)) {
    return { raw: undefined, seeded: false };
  }
  return { raw: JSON.parse(JSON.stringify(shared)), seeded: true };
}

/** ui_preferences PATCH body that saves this product's leads listing. */
export function leadsListingPatch(nextUi) {
  return { listings: { [LEADS_LISTING_KEY]: nextUi } };
}

export function isLeadsListingEmpty(raw) {
  if (!raw || typeof raw !== "object") return true;
  const hasViews = Array.isArray(raw.views) && raw.views.length > 0;
  const hasOverrides =
    raw.defaultOverrides &&
    typeof raw.defaultOverrides === "object" &&
    raw.defaultOverrides.visibility &&
    typeof raw.defaultOverrides.visibility === "object";
  if (hasViews || hasOverrides) return false;
  if (raw.activeViewId && raw.activeViewId !== DEFAULT_LEADS_VIEW_ID) return false;
  return true;
}

export function patchColumnVisibilityInLeadsUi(leadsUi, columnId, checked, columns) {
  if (columnId === "name") return leadsUi;
  const checkedBool = checked === true;
  if (leadsUi.activeViewId === DEFAULT_LEADS_VIEW_ID) {
    const defaults = getDefaultLeadsColumnVisibility(columns);
    const base = leadsUi.defaultOverrides?.visibility
      ? mergeLeadsColumnVisibility(leadsUi.defaultOverrides.visibility, defaults)
      : { ...defaults };
    const vis = { ...base, [columnId]: checkedBool };
    for (const c of columns) {
      if (c.alwaysVisible) vis[c.id] = true;
    }
    const order = normalizeColumnOrder(
      leadsUi.defaultOverrides?.order || displayOrderFromVisibility(vis, columns),
      vis,
      columns,
    );
    return {
      ...leadsUi,
      defaultOverrides: withPreservedColumnLabels(
        { visibility: vis, order },
        leadsUi.defaultOverrides,
      ),
    };
  }
  const view = leadsUi.views.find((v) => v.id === leadsUi.activeViewId);
  if (!view) return leadsUi;
  const vis = {
    ...visibilityFromOrder(view.order, columns),
    [columnId]: checkedBool,
  };
  for (const c of columns) {
    if (c.alwaysVisible) vis[c.id] = true;
  }
  const order = normalizeColumnOrder(view.order, vis, columns);
  return {
    ...leadsUi,
    views: leadsUi.views.map((v) =>
      v.id === view.id ? { ...v, order } : v,
    ),
  };
}

export function selectAllOptionalColumnsInLeadsUi(leadsUi, columns) {
  if (leadsUi.activeViewId === DEFAULT_LEADS_VIEW_ID) {
    const defaults = getDefaultLeadsColumnVisibility(columns);
    const base = leadsUi.defaultOverrides?.visibility
      ? mergeLeadsColumnVisibility(leadsUi.defaultOverrides.visibility, defaults)
      : { ...defaults };
    const vis = { ...base };
    for (const c of columns) {
      vis[c.id] = true;
    }
    const order = normalizeColumnOrder(
      displayOrderFromVisibility(vis, columns),
      vis,
      columns,
    );
    return {
      ...leadsUi,
      defaultOverrides: withPreservedColumnLabels(
        { visibility: vis, order },
        leadsUi.defaultOverrides,
      ),
    };
  }
  const view = leadsUi.views.find((v) => v.id === leadsUi.activeViewId);
  if (!view) return leadsUi;
  const vis = { ...visibilityFromOrder(view.order, columns) };
  for (const c of columns) {
    vis[c.id] = true;
  }
  const order = normalizeColumnOrder(view.order, vis, columns);
  return {
    ...leadsUi,
    views: leadsUi.views.map((v) =>
      v.id === view.id ? { ...v, order } : v,
    ),
  };
}

export function deselectAllOptionalColumnsInLeadsUi(leadsUi, columns) {
  if (leadsUi.activeViewId === DEFAULT_LEADS_VIEW_ID) {
    const defaults = getDefaultLeadsColumnVisibility(columns);
    const base = leadsUi.defaultOverrides?.visibility
      ? mergeLeadsColumnVisibility(leadsUi.defaultOverrides.visibility, defaults)
      : { ...defaults };
    const vis = { ...base };
    for (const c of columns) {
      if (c.alwaysVisible) vis[c.id] = true;
      else vis[c.id] = false;
    }
    const order = normalizeColumnOrder(
      leadsUi.defaultOverrides?.order || displayOrderFromVisibility(vis, columns),
      vis,
      columns,
    );
    return {
      ...leadsUi,
      defaultOverrides: withPreservedColumnLabels(
        { visibility: vis, order },
        leadsUi.defaultOverrides,
      ),
    };
  }
  const view = leadsUi.views.find((v) => v.id === leadsUi.activeViewId);
  if (!view) return leadsUi;
  const vis = { ...visibilityFromOrder(view.order, columns) };
  for (const c of columns) {
    if (c.alwaysVisible) vis[c.id] = true;
    else vis[c.id] = false;
  }
  const order = normalizeColumnOrder(view.order, vis, columns);
  return {
    ...leadsUi,
    views: leadsUi.views.map((v) =>
      v.id === view.id ? { ...v, order } : v,
    ),
  };
}

export function resetLeadsUiToCodeDefaults(leadsUi) {
  return {
    ...leadsUi,
    activeViewId: DEFAULT_LEADS_VIEW_ID,
    defaultOverrides: null,
  };
}

export function setActiveLeadsView(leadsUi, viewId) {
  if (isPredefinedLeadsViewId(viewId)) {
    return { ...leadsUi, activeViewId: viewId };
  }
  const exists = (leadsUi.views || []).some((v) => v.id === viewId);
  if (!exists) return leadsUi;
  return { ...leadsUi, activeViewId: viewId };
}

export function appendSavedLeadsView(leadsUi, config, columns) {
  const id =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const vis = visibilityFromOrder(config.order, columns);
  const order = normalizeColumnOrder(config.order, vis, columns);
  const newView = {
    id,
    title: (config.title || "").trim(),
    description: config.description?.trim() || undefined,
    order,
    columnLabels:
      config.columnLabels && typeof config.columnLabels === "object"
        ? { ...config.columnLabels }
        : {},
    filters:
      config.filters && typeof config.filters === "object"
        ? { ...config.filters }
        : undefined,
    search: typeof config.search === "string" ? config.search : undefined,
    ordering:
      typeof config.ordering === "string" ? config.ordering : undefined,
    createdAt: new Date().toISOString(),
  };
  return {
    ...leadsUi,
    views: [...(leadsUi.views || []), newView],
    activeViewId: id,
  };
}

export function updateSavedLeadsView(leadsUi, viewId, config, columns) {
  const vis = visibilityFromOrder(config.order, columns);
  const order = normalizeColumnOrder(config.order, vis, columns);
  const views = (leadsUi.views || []).map((v) =>
    v.id === viewId
      ? {
          ...v,
          title: (config.title || "").trim(),
          description: config.description?.trim() || undefined,
          order,
          columnLabels:
            config.columnLabels && typeof config.columnLabels === "object"
              ? { ...config.columnLabels }
              : {},
          filters:
            config.filters && typeof config.filters === "object"
              ? { ...config.filters }
              : undefined,
          search: typeof config.search === "string" ? config.search : undefined,
          ordering:
            typeof config.ordering === "string" ? config.ordering : undefined,
        }
      : v,
  );
  return { ...leadsUi, views };
}

export function deleteSavedLeadsView(leadsUi, viewId) {
  const views = (leadsUi.views || []).filter((v) => v.id !== viewId);
  let activeViewId = leadsUi.activeViewId;
  if (activeViewId === viewId) {
    activeViewId = DEFAULT_LEADS_VIEW_ID;
  }
  return { ...leadsUi, views, activeViewId };
}

export function duplicateSavedLeadsView(leadsUi, viewId) {
  const src = (leadsUi.views || []).find((v) => v.id === viewId);
  if (!src) return leadsUi;
  const id =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const baseTitle = src.title || "View";
  const title = `Copy of ${baseTitle}`.slice(0, 120);
  const copy = {
    id,
    title,
    description: src.description,
    order: [...(src.order || [])],
    columnLabels: src.columnLabels ? { ...src.columnLabels } : {},
    filters:
      src.filters && typeof src.filters === "object"
        ? { ...src.filters }
        : undefined,
    search: typeof src.search === "string" ? src.search : undefined,
    ordering: typeof src.ordering === "string" ? src.ordering : undefined,
    createdAt: new Date().toISOString(),
  };
  return {
    ...leadsUi,
    views: [...(leadsUi.views || []), copy],
    activeViewId: id,
  };
}
