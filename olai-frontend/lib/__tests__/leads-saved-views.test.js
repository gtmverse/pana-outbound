/**
 * Saved lead views (Pana Olai): stored under ui_preferences.listings.olai_leads,
 * saved with their filters (Notes conditions included) and restored from them.
 */
import {
  DEFAULT_LEADS_VIEW_ID,
  LEADS_FILTER_DEFAULTS,
  LEADS_LISTING_KEY,
  appendSavedLeadsView,
  areLeadsTableSnapshotsEqual,
  buildLeadsTableSnapshot,
  createLeadsViewConfigFromSnapshot,
  deleteSavedLeadsView,
  emptyLeadsListingState,
  getActiveLeadsViewSnapshot,
  leadsListingFromPreferences,
  leadsListingPatch,
  normalizeLeadsListingState,
  updateSavedLeadsView,
} from "@/lib/leads-table-views";

const COLUMNS = [
  { id: "name", label: "Lead", alwaysVisible: true, defaultVisible: true },
  { id: "email", label: "Email", defaultVisible: true },
  { id: "notes", label: "Notes", defaultVisible: true },
];

const NOTES_FLT = ["notes|contains|pricing", "notes|not_empty|1"];

function workingSnapshot(filters, extra = {}) {
  return buildLeadsTableSnapshot({
    filters: { ...LEADS_FILTER_DEFAULTS, ...filters },
    search: extra.search || "",
    ordering: extra.ordering || "-captured_at",
    columnDisplayOrder: ["name", "email", "notes"],
    columnVisibility: { name: true, email: true, notes: true },
    columnLabels: {},
    columns: COLUMNS,
  });
}

function saveNewView(ui, title, snapshot) {
  return appendSavedLeadsView(
    ui,
    createLeadsViewConfigFromSnapshot({ title }, snapshot),
    COLUMNS,
  );
}

describe("Olai saved-view storage key", () => {
  const eventsViews = {
    activeViewId: "e1",
    views: [{ id: "e1", title: "Events view", order: ["name"], filters: { flt: ["notes|empty|1"] } }],
  };

  test("uses its own listings.olai_leads, not Events' listings.leads", () => {
    expect(LEADS_LISTING_KEY).toBe("olai_leads");
    const ui = { views: [{ id: "v1", title: "A", order: ["name"] }] };
    expect(leadsListingPatch(ui)).toEqual({ listings: { olai_leads: ui } });
  });

  test("reads its own views when it has any", () => {
    const own = { views: [{ id: "o", title: "Olai", order: ["name"] }] };
    expect(
      leadsListingFromPreferences({ listings: { leads: eventsViews, olai_leads: own } }),
    ).toEqual({ raw: own, seeded: false });
  });

  test("keeps its own empty list instead of re-copying Events' views", () => {
    const own = { activeViewId: DEFAULT_LEADS_VIEW_ID, views: [], defaultOverrides: null };
    expect(
      leadsListingFromPreferences({ listings: { leads: eventsViews, olai_leads: own } }),
    ).toEqual({ raw: own, seeded: false });
  });

  test("first time, copies the shared views so none are lost", () => {
    const prefs = { listings: { leads: eventsViews } };
    const { raw, seeded } = leadsListingFromPreferences(prefs);
    expect(seeded).toBe(true);
    expect(raw).toEqual(eventsViews);
    // A copy: editing Olai's views later can't change Events'.
    raw.views[0].title = "Renamed in Olai";
    raw.views.pop();
    expect(prefs.listings.leads.views[0].title).toBe("Events view");
    expect(prefs.listings.leads.views).toHaveLength(1);
  });

  test("nothing to copy → nothing seeded", () => {
    expect(leadsListingFromPreferences({ listings: {} })).toEqual({
      raw: undefined,
      seeded: false,
    });
    expect(
      leadsListingFromPreferences({ listings: { leads: { views: [] } } }),
    ).toEqual({ raw: undefined, seeded: false });
    expect(leadsListingFromPreferences(undefined)).toEqual({
      raw: undefined,
      seeded: false,
    });
  });
});

describe("saved view lifecycle", () => {
  test("save → restore gives back every filter, Notes conditions included", () => {
    const snap = workingSnapshot(
      { status: "contacted", flt: NOTES_FLT },
      { search: "acme", ordering: "company" },
    );
    const ui = saveNewView(emptyLeadsListingState(), "Pricing follow-ups", snap);

    expect(ui.views).toHaveLength(1);
    expect(ui.activeViewId).toBe(ui.views[0].id);

    // Round-trip through what the server stores, as a new session would.
    const reloaded = normalizeLeadsListingState(
      JSON.parse(JSON.stringify(ui)),
      COLUMNS,
    );
    const restored = getActiveLeadsViewSnapshot(reloaded, COLUMNS, {}, {});
    expect(restored.filters.flt).toEqual(NOTES_FLT);
    expect(restored.filters.status).toBe("contacted");
    expect(restored.search).toBe("acme");
    expect(restored.ordering).toBe("company");
    // Applying it leaves nothing "unsaved".
    expect(areLeadsTableSnapshotsEqual(restored, snap)).toBe(true);
  });

  test("changing a Notes condition marks the view as changed", () => {
    const snap = workingSnapshot({ flt: ["notes|contains|pricing"] });
    const ui = saveNewView(emptyLeadsListingState(), "V", snap);
    const persisted = getActiveLeadsViewSnapshot(ui, COLUMNS, {}, {});
    const edited = workingSnapshot({ flt: ["notes|not_contains|pricing"] });
    expect(areLeadsTableSnapshotsEqual(persisted, edited)).toBe(false);
  });

  test("update replaces filters, rename keeps them, delete falls back to All Leads", () => {
    let ui = saveNewView(
      emptyLeadsListingState(),
      "Mine",
      workingSnapshot({ flt: ["notes|empty|1"] }),
    );
    const id = ui.views[0].id;

    // Edit: save new filters into the same view.
    ui = updateSavedLeadsView(
      ui,
      id,
      createLeadsViewConfigFromSnapshot(
        { title: "Mine" },
        workingSnapshot({ source: "qr", flt: ["notes|contains|demo"] }),
      ),
      COLUMNS,
    );
    expect(ui.views[0].filters.flt).toEqual(["notes|contains|demo"]);
    expect(ui.views[0].filters.source).toBe("qr");

    // Rename: new title, same filters and columns.
    const before = ui.views[0];
    ui = updateSavedLeadsView(
      ui,
      id,
      {
        title: "  Demo requests  ",
        order: before.order,
        filters: before.filters,
        search: before.search,
        ordering: before.ordering,
        columnLabels: before.columnLabels,
      },
      COLUMNS,
    );
    expect(ui.views[0].title).toBe("Demo requests");
    expect(ui.views[0].filters).toEqual(before.filters);
    expect(ui.views[0].order).toEqual(before.order);

    // Delete the open view.
    ui = deleteSavedLeadsView(ui, id);
    expect(ui.views).toEqual([]);
    expect(ui.activeViewId).toBe(DEFAULT_LEADS_VIEW_ID);
  });

  test("views keep their own filters", () => {
    let ui = saveNewView(
      emptyLeadsListingState(),
      "Empty notes",
      workingSnapshot({ flt: ["notes|empty|1"] }),
    );
    ui = saveNewView(
      ui,
      "Has notes",
      workingSnapshot({ flt: ["notes|not_empty|1"] }),
    );
    const [a, b] = ui.views;
    expect(
      getActiveLeadsViewSnapshot({ ...ui, activeViewId: a.id }, COLUMNS).filters
        .flt,
    ).toEqual(["notes|empty|1"]);
    expect(
      getActiveLeadsViewSnapshot({ ...ui, activeViewId: b.id }, COLUMNS).filters
        .flt,
    ).toEqual(["notes|not_empty|1"]);
  });
});
