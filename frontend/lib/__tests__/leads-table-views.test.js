import {
  PREDEFINED_LEADS_VIEW_IDS,
  isPredefinedLeadsViewId,
  isDynamicPredefinedLeadsViewId,
  resolvePredefinedLeadsViewFilters,
  setActiveLeadsView,
  getPredefinedLeadsViewTitle,
  buildLeadsTableSnapshot,
  areLeadsTableSnapshotsEqual,
  LEADS_FILTER_DEFAULTS,
} from "@/lib/leads-table-views";

const MINIMAL_COLUMNS = [
  { id: "name", label: "Lead", alwaysVisible: true, defaultVisible: true },
  { id: "email", label: "Email", alwaysVisible: false, defaultVisible: true },
];

describe("predefined leads views", () => {
  test("includes all seven product views", () => {
    expect(getPredefinedLeadsViewTitle(PREDEFINED_LEADS_VIEW_IDS.ALL)).toBe(
      "All Leads",
    );
    expect(
      getPredefinedLeadsViewTitle(PREDEFINED_LEADS_VIEW_IDS.NEW_THIS_WEEK),
    ).toBe("New This Week");
    expect(
      getPredefinedLeadsViewTitle(PREDEFINED_LEADS_VIEW_IDS.THIS_MONTH),
    ).toBe("This Month");
    expect(getPredefinedLeadsViewTitle(PREDEFINED_LEADS_VIEW_IDS.MY_LEADS)).toBe(
      "My Leads",
    );
    expect(getPredefinedLeadsViewTitle(PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS)).toBe(
      "Hot Leads",
    );
    expect(
      getPredefinedLeadsViewTitle(PREDEFINED_LEADS_VIEW_IDS.SCANNED_LEADS),
    ).toBe("Scanned Leads");
    expect(
      getPredefinedLeadsViewTitle(PREDEFINED_LEADS_VIEW_IDS.UNASSIGNED),
    ).toBe("Unassigned Leads");
  });

  test("resolvePredefinedLeadsViewFilters maps view ids to filters", () => {
    const userId = "user-123";
    const referenceDate = new Date("2026-07-08T12:00:00");

    expect(
      resolvePredefinedLeadsViewFilters(PREDEFINED_LEADS_VIEW_IDS.ALL, {
        userId,
        referenceDate,
      }).source,
    ).toBe("all");

    expect(
      resolvePredefinedLeadsViewFilters(PREDEFINED_LEADS_VIEW_IDS.ALL, {})
        .pana_lifecycle_stage,
    ).toBe("all");

    expect(
      resolvePredefinedLeadsViewFilters(
        PREDEFINED_LEADS_VIEW_IDS.NEW_THIS_WEEK,
        { referenceDate },
      ).created_from,
    ).toBe("2026-07-06");

    expect(
      resolvePredefinedLeadsViewFilters(PREDEFINED_LEADS_VIEW_IDS.THIS_MONTH, {
        referenceDate,
      }),
    ).toEqual({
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
      created_from: "2026-07-01",
      created_to: "2026-07-31",
      flt: [],
    });

    expect(
      resolvePredefinedLeadsViewFilters(PREDEFINED_LEADS_VIEW_IDS.MY_LEADS, {})
        .assigned_to,
    ).toBe("mine");

    expect(
      resolvePredefinedLeadsViewFilters(PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS, {})
        .score_range,
    ).toBe("hot");

    expect(
      resolvePredefinedLeadsViewFilters(PREDEFINED_LEADS_VIEW_IDS.SCANNED_LEADS, {})
        .source,
    ).toBe("scanned");

    expect(
      resolvePredefinedLeadsViewFilters(PREDEFINED_LEADS_VIEW_IDS.UNASSIGNED, {})
        .assigned_to,
    ).toBe("unassigned");
  });

  test("setActiveLeadsView accepts predefined ids without saved views", () => {
    const next = setActiveLeadsView(
      { activeViewId: PREDEFINED_LEADS_VIEW_IDS.ALL, views: [] },
      PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS,
    );
    expect(next.activeViewId).toBe(PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS);
  });

  test("isPredefinedLeadsViewId and dynamic helper", () => {
    expect(isPredefinedLeadsViewId(PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS)).toBe(
      true,
    );
    expect(isPredefinedLeadsViewId("custom-view-id")).toBe(false);
    expect(
      isDynamicPredefinedLeadsViewId(PREDEFINED_LEADS_VIEW_IDS.NEW_THIS_WEEK),
    ).toBe(true);
    expect(
      isDynamicPredefinedLeadsViewId(PREDEFINED_LEADS_VIEW_IDS.THIS_MONTH),
    ).toBe(true);
    expect(
      isDynamicPredefinedLeadsViewId(PREDEFINED_LEADS_VIEW_IDS.MY_LEADS),
    ).toBe(false);
    expect(
      isDynamicPredefinedLeadsViewId(PREDEFINED_LEADS_VIEW_IDS.HOT_LEADS),
    ).toBe(false);
  });
});

describe("leads view snapshots include condition filters", () => {
  test("changing flt marks snapshots unequal", () => {
    const base = buildLeadsTableSnapshot({
      filters: { ...LEADS_FILTER_DEFAULTS },
      search: "",
      ordering: "-created_at",
      columnDisplayOrder: ["name", "email"],
      columnVisibility: { name: true, email: true },
      columnLabels: {},
      columns: MINIMAL_COLUMNS,
    });
    const withFlt = buildLeadsTableSnapshot({
      filters: {
        ...LEADS_FILTER_DEFAULTS,
        flt: ["email|contains|trygridapps"],
      },
      search: "",
      ordering: "-created_at",
      columnDisplayOrder: ["name", "email"],
      columnVisibility: { name: true, email: true },
      columnLabels: {},
      columns: MINIMAL_COLUMNS,
    });
    expect(areLeadsTableSnapshotsEqual(base, withFlt)).toBe(false);
  });

  test("missing flt on saved view equals empty flt", () => {
    const withoutKey = buildLeadsTableSnapshot({
      filters: { status: "all" },
      search: "",
      ordering: "-created_at",
      columnDisplayOrder: ["name"],
      columnVisibility: { name: true },
      columnLabels: {},
      columns: MINIMAL_COLUMNS,
    });
    const withEmpty = buildLeadsTableSnapshot({
      filters: { ...LEADS_FILTER_DEFAULTS, flt: [] },
      search: "",
      ordering: "-created_at",
      columnDisplayOrder: ["name"],
      columnVisibility: { name: true },
      columnLabels: {},
      columns: MINIMAL_COLUMNS,
    });
    expect(areLeadsTableSnapshotsEqual(withoutKey, withEmpty)).toBe(true);
  });
});
