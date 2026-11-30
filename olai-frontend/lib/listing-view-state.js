export function normalizeListingFilters(filters) {
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
    return {};
  }
  return Object.keys(filters)
    .sort()
    .reduce((acc, key) => {
      acc[key] = filters[key];
      return acc;
    }, {});
}

export function normalizeListingOrder(order) {
  return Array.isArray(order) ? order.map(String) : [];
}

/** Keep non-empty string overrides only, keys sorted for stable compare. */
export function normalizeListingColumnLabels(labels) {
  if (!labels || typeof labels !== "object" || Array.isArray(labels)) {
    return {};
  }
  return Object.keys(labels)
    .sort()
    .reduce((acc, key) => {
      const value = labels[key];
      if (typeof value === "string" && value.trim()) {
        acc[String(key)] = value.trim();
      }
      return acc;
    }, {});
}

export function buildListingViewSnapshot({
  filters,
  search,
  ordering,
  order,
  columnLabels,
}) {
  return {
    filters: normalizeListingFilters(filters),
    search: typeof search === "string" ? search : "",
    ordering: typeof ordering === "string" ? ordering : "",
    order: normalizeListingOrder(order),
    columnLabels: normalizeListingColumnLabels(columnLabels),
  };
}

export function areListingViewSnapshotsEqual(a, b) {
  return (
    JSON.stringify(buildListingViewSnapshot(a || {})) ===
    JSON.stringify(buildListingViewSnapshot(b || {}))
  );
}

export function hasUnsavedListingViewChanges(current, baseline) {
  return !areListingViewSnapshotsEqual(current, baseline);
}
