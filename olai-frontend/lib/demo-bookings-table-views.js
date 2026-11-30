import {
  areListingViewSnapshotsEqual,
  buildListingViewSnapshot,
} from "@/lib/listing-view-state";

export const DEFAULT_DEMO_BOOKINGS_VIEW_ID = "__default__";
/** Display label for the built-in “all rows” table view (toolbar + dropdown). */
export const DEFAULT_DEMO_BOOKINGS_VIEW_LABEL = "All View";

export function emptyDemoBookingsListingState() {
  return {
    activeViewId: DEFAULT_DEMO_BOOKINGS_VIEW_ID,
    views: [],
  };
}

export function normalizeDemoBookingsListingState(raw) {
  const views = Array.isArray(raw?.views)
    ? raw.views.map((v) => ({
        id: String(v.id),
        title: String(v.title ?? ""),
        description: v.description ? String(v.description) : undefined,
        filters: v.filters && typeof v.filters === "object" ? { ...v.filters } : undefined,
        search: typeof v.search === "string" ? v.search : undefined,
        ordering: typeof v.ordering === "string" ? v.ordering : undefined,
        createdAt: v.createdAt ? String(v.createdAt) : undefined,
      }))
    : [];

  const activeViewId =
    raw?.activeViewId && typeof raw.activeViewId === "string"
      ? raw.activeViewId
      : DEFAULT_DEMO_BOOKINGS_VIEW_ID;

  return { activeViewId, views };
}

export function isDemoBookingsListingEmpty(raw) {
  if (!raw || typeof raw !== "object") return true;
  const hasViews = Array.isArray(raw.views) && raw.views.length > 0;
  if (hasViews) return false;
  if (
    raw.activeViewId &&
    typeof raw.activeViewId === "string" &&
    raw.activeViewId !== DEFAULT_DEMO_BOOKINGS_VIEW_ID
  ) {
    return false;
  }
  return true;
}

export function getActiveDemoBookingsViewSnapshot(listingUi, defaultSnapshot = {}) {
  const activeId = listingUi?.activeViewId || DEFAULT_DEMO_BOOKINGS_VIEW_ID;
  if (activeId === DEFAULT_DEMO_BOOKINGS_VIEW_ID) {
    return buildListingViewSnapshot({
      filters: defaultSnapshot.filters || {},
      search: defaultSnapshot.search || "",
      ordering: defaultSnapshot.ordering || "",
      order: defaultSnapshot.order || [],
    });
  }

  const view = (listingUi?.views || []).find((v) => v.id === activeId);
  if (!view) {
    return getActiveDemoBookingsViewSnapshot(
      { ...listingUi, activeViewId: DEFAULT_DEMO_BOOKINGS_VIEW_ID },
      defaultSnapshot,
    );
  }

  return buildListingViewSnapshot({
    filters: view.filters || defaultSnapshot.filters || {},
    search:
      typeof view.search === "string" ? view.search : (defaultSnapshot.search ?? ""),
    ordering:
      typeof view.ordering === "string"
        ? view.ordering
        : (defaultSnapshot.ordering ?? ""),
    order: defaultSnapshot.order || [],
  });
}

export function buildDemoBookingsTableSnapshot({ filters, search, ordering }) {
  return buildListingViewSnapshot({
    filters:
      filters && typeof filters === "object" && !Array.isArray(filters) ? { ...filters } : {},
    search: typeof search === "string" ? search : "",
    ordering: typeof ordering === "string" ? ordering : "",
    order: [],
  });
}

export function areDemoBookingsTableSnapshotsEqual(a, b) {
  return areListingViewSnapshotsEqual(a, b);
}

export function createDemoBookingsViewConfigFromSnapshot(config = {}, snapshot = {}) {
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
  };
}

export function setActiveDemoBookingsView(listingUi, viewId) {
  if (viewId === DEFAULT_DEMO_BOOKINGS_VIEW_ID) {
    return { ...listingUi, activeViewId: DEFAULT_DEMO_BOOKINGS_VIEW_ID };
  }
  const exists = (listingUi.views || []).some((v) => v.id === viewId);
  if (!exists) return listingUi;
  return { ...listingUi, activeViewId: viewId };
}

export function appendSavedDemoBookingsView(listingUi, config) {
  const id =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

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
    createdAt: new Date().toISOString(),
  };

  return {
    ...listingUi,
    views: [...(listingUi.views || []), newView],
    activeViewId: id,
  };
}

export function updateSavedDemoBookingsView(listingUi, viewId, config) {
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
        }
      : v,
  );
  return { ...listingUi, views };
}

export function deleteSavedDemoBookingsView(listingUi, viewId) {
  const views = (listingUi.views || []).filter((v) => v.id !== viewId);
  let activeViewId = listingUi.activeViewId;
  if (activeViewId === viewId) {
    activeViewId = DEFAULT_DEMO_BOOKINGS_VIEW_ID;
  }
  return { ...listingUi, views, activeViewId };
}

export function duplicateSavedDemoBookingsView(listingUi, viewId) {
  const src = (listingUi.views || []).find((v) => v.id === viewId);
  if (!src) return listingUi;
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
    filters:
      src.filters && typeof src.filters === "object" ? { ...src.filters } : undefined,
    search: typeof src.search === "string" ? src.search : undefined,
    ordering: typeof src.ordering === "string" ? src.ordering : undefined,
    createdAt: new Date().toISOString(),
  };

  return {
    ...listingUi,
    views: [...(listingUi.views || []), copy],
    activeViewId: id,
  };
}
