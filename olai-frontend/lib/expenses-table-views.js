import {
  areListingViewSnapshotsEqual,
  buildListingViewSnapshot,
} from "@/lib/listing-view-state";

export const DEFAULT_EXPENSES_VIEW_ID = "__default__";
export const DEFAULT_EXPENSES_VIEW_LABEL = "All Expenses";

function newViewId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function normalizeView(v) {
  return {
    id: String(v.id),
    title: String(v.title ?? ""),
    description: v.description ? String(v.description) : undefined,
    filters: v.filters && typeof v.filters === "object" ? { ...v.filters } : undefined,
    search: typeof v.search === "string" ? v.search : undefined,
    ordering: typeof v.ordering === "string" ? v.ordering : undefined,
    order: Array.isArray(v.order) ? v.order.map(String) : [],
    columnLabels:
      v.columnLabels && typeof v.columnLabels === "object"
        ? { ...v.columnLabels }
        : undefined,
    createdAt: v.createdAt ? String(v.createdAt) : undefined,
  };
}

export function emptyExpensesListingState() {
  return {
    activeViewId: DEFAULT_EXPENSES_VIEW_ID,
    views: [],
  };
}

export function normalizeExpensesListingState(raw) {
  const views = Array.isArray(raw?.views) ? raw.views.map(normalizeView) : [];
  const activeViewId =
    raw?.activeViewId && typeof raw.activeViewId === "string"
      ? raw.activeViewId
      : DEFAULT_EXPENSES_VIEW_ID;
  return { activeViewId, views };
}

export function isExpensesListingEmpty(raw) {
  if (!raw || typeof raw !== "object") return true;
  if (Array.isArray(raw.views) && raw.views.length > 0) return false;
  if (
    raw.activeViewId &&
    typeof raw.activeViewId === "string" &&
    raw.activeViewId !== DEFAULT_EXPENSES_VIEW_ID
  ) {
    return false;
  }
  return true;
}

export function buildExpensesTableSnapshot({
  filters,
  search,
  ordering,
  order,
  columnLabels,
}) {
  return buildListingViewSnapshot({
    filters:
      filters && typeof filters === "object" && !Array.isArray(filters)
        ? { ...filters }
        : {},
    search: typeof search === "string" ? search : "",
    ordering: typeof ordering === "string" ? ordering : "",
    order: Array.isArray(order) ? order : [],
    columnLabels:
      columnLabels && typeof columnLabels === "object" ? columnLabels : {},
  });
}

export function getActiveExpensesViewSnapshot(listingUi, defaultSnapshot = {}) {
  const activeId = listingUi?.activeViewId || DEFAULT_EXPENSES_VIEW_ID;
  if (activeId === DEFAULT_EXPENSES_VIEW_ID) {
    return buildExpensesTableSnapshot(defaultSnapshot);
  }
  const view = (listingUi?.views || []).find((v) => v.id === activeId);
  if (!view) {
    return getActiveExpensesViewSnapshot(
      { ...listingUi, activeViewId: DEFAULT_EXPENSES_VIEW_ID },
      defaultSnapshot,
    );
  }
  return buildExpensesTableSnapshot({
    filters: view.filters || defaultSnapshot.filters || {},
    search:
      typeof view.search === "string" ? view.search : (defaultSnapshot.search ?? ""),
    ordering:
      typeof view.ordering === "string"
        ? view.ordering
        : (defaultSnapshot.ordering ?? ""),
    order: Array.isArray(view.order) ? view.order : (defaultSnapshot.order || []),
    columnLabels: view.columnLabels || defaultSnapshot.columnLabels || {},
  });
}

export function areExpensesTableSnapshotsEqual(a, b) {
  return areListingViewSnapshotsEqual(a, b);
}

export function createExpensesViewConfigFromSnapshot(config = {}, snapshot = {}) {
  return {
    title: (config.title || "").trim(),
    description: config.description?.trim() || undefined,
    filters:
      snapshot.filters &&
      typeof snapshot.filters === "object" &&
      !Array.isArray(snapshot.filters)
        ? { ...snapshot.filters }
        : {},
    search: typeof snapshot.search === "string" ? snapshot.search : "",
    ordering: typeof snapshot.ordering === "string" ? snapshot.ordering : "",
    order: Array.isArray(snapshot.order) ? snapshot.order.map(String) : [],
    columnLabels:
      snapshot.columnLabels && typeof snapshot.columnLabels === "object"
        ? { ...snapshot.columnLabels }
        : {},
  };
}

export function setActiveExpensesView(listingUi, viewId) {
  if (viewId === DEFAULT_EXPENSES_VIEW_ID) {
    return { ...listingUi, activeViewId: DEFAULT_EXPENSES_VIEW_ID };
  }
  const exists = (listingUi.views || []).some((v) => v.id === viewId);
  if (!exists) return listingUi;
  return { ...listingUi, activeViewId: viewId };
}

export function appendSavedExpensesView(listingUi, config) {
  const id = newViewId();
  const newView = {
    id,
    title: (config.title || "").trim(),
    description: config.description?.trim() || undefined,
    filters:
      config.filters && typeof config.filters === "object"
        ? { ...config.filters }
        : undefined,
    search: typeof config.search === "string" ? config.search : undefined,
    ordering: typeof config.ordering === "string" ? config.ordering : undefined,
    order: Array.isArray(config.order) ? config.order.map(String) : [],
    columnLabels:
      config.columnLabels && typeof config.columnLabels === "object"
        ? { ...config.columnLabels }
        : undefined,
    createdAt: new Date().toISOString(),
  };
  return {
    ...listingUi,
    views: [...(listingUi.views || []), newView],
    activeViewId: id,
  };
}

export function updateSavedExpensesView(listingUi, viewId, config) {
  const views = (listingUi.views || []).map((v) =>
    v.id === viewId
      ? {
          ...v,
          title: (config.title || "").trim(),
          description: config.description?.trim() || undefined,
          filters:
            config.filters && typeof config.filters === "object"
              ? { ...config.filters }
              : undefined,
          search: typeof config.search === "string" ? config.search : undefined,
          ordering:
            typeof config.ordering === "string" ? config.ordering : undefined,
          order: Array.isArray(config.order) ? config.order.map(String) : [],
          columnLabels:
            config.columnLabels && typeof config.columnLabels === "object"
              ? { ...config.columnLabels }
              : undefined,
        }
      : v,
  );
  return { ...listingUi, views };
}

export function deleteSavedExpensesView(listingUi, viewId) {
  const views = (listingUi.views || []).filter((v) => v.id !== viewId);
  let activeViewId = listingUi.activeViewId;
  if (activeViewId === viewId) activeViewId = DEFAULT_EXPENSES_VIEW_ID;
  return { ...listingUi, views, activeViewId };
}

export function duplicateSavedExpensesView(listingUi, viewId) {
  const src = (listingUi.views || []).find((v) => v.id === viewId);
  if (!src) return listingUi;
  const id = newViewId();
  const copy = {
    id,
    title: `Copy of ${src.title || "View"}`.slice(0, 120),
    description: src.description,
    filters:
      src.filters && typeof src.filters === "object" ? { ...src.filters } : undefined,
    search: typeof src.search === "string" ? src.search : undefined,
    ordering: typeof src.ordering === "string" ? src.ordering : undefined,
    order: Array.isArray(src.order) ? src.order.map(String) : [],
    columnLabels:
      src.columnLabels && typeof src.columnLabels === "object"
        ? { ...src.columnLabels }
        : undefined,
    createdAt: new Date().toISOString(),
  };
  return {
    ...listingUi,
    views: [...(listingUi.views || []), copy],
    activeViewId: id,
  };
}
