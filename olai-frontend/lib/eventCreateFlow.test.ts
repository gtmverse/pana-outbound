import {
  applyEventPrefillToFormData,
  defaultSponsoredEventSubtypeId,
  defaultSponsoredEventTypeId,
  defaultSubtypeIdForType,
  filterTypesForParticipation,
  filterUpcomingDiscoveredEvents,
  isUpcomingDiscoveredEvent,
  resolveEventTypeSubtype,
  type EventTypeRecord,
} from "./eventCreateFlow";

function type(
  id: string,
  name: string,
  meta: EventTypeRecord["metadata"] = {},
  extras: Partial<EventTypeRecord> = {},
): EventTypeRecord {
  return {
    type_id: id,
    name,
    metadata: meta,
    ...extras,
  };
}

describe("filterTypesForParticipation", () => {
  const catalog: EventTypeRecord[] = [
    type("owned-meetup", "Meetup", {
      ownership: "owned",
      sort_order: 1,
      format_key: "meetup",
    }),
    type("owned-full", "Full Event", {
      ownership: "owned",
      sort_order: 2,
      format_key: "full_event",
    }),
    type("owned-webinar", "Webinar", {
      ownership: "owned",
      sort_order: 3,
      format_key: "webinar",
      coming_soon: true,
    }),
    type("ws-meetup", "Meetup", {}, { is_system_default: false }),
    type("ws-webinar", "Webinar", {}, { is_system_default: false }),
    type("ws-trade", "Trade Show", {}, { is_system_default: false }),
    type("ws-conf", "Conference", {}, { is_system_default: false }),
    type("ws-workshop", "Workshop", {}, { is_system_default: false }),
    type("legacy-phys", "Physical / In-person", { legacy: true }),
    type("sponsored-in", "In-person", {
      ownership: "sponsored",
      sort_order: 1,
    }),
  ];

  it("returns only owned taxonomy types for owned create flow", () => {
    const result = filterTypesForParticipation(catalog, "owned");
    expect(result.map((row) => row.type_id)).toEqual([
      "owned-meetup",
      "owned-full",
    ]);
  });

  it("returns only sponsored taxonomy types for sponsored create flow", () => {
    const withFormats = [
      ...catalog,
      type("sponsored-virt", "Sponsored Virtual", {
        ownership: "sponsored",
        sort_order: 2,
        format_key: "virtual",
        label: "Virtual",
      }),
      type("sponsored-hybrid", "Sponsored Hybrid", {
        ownership: "sponsored",
        sort_order: 3,
        format_key: "hybrid",
        label: "Hybrid",
      }),
    ];
    const result = filterTypesForParticipation(withFormats, "sponsored");
    expect(result.map((row) => row.type_id)).toEqual([
      "sponsored-in",
      "sponsored-virt",
      "sponsored-hybrid",
    ]);
  });

  it("excludes coming-soon types unless already selected", () => {
    const owned = filterTypesForParticipation(catalog, "owned");
    expect(owned.map((row) => row.type_id)).not.toContain("owned-webinar");

    const editingWebinar = filterTypesForParticipation(
      catalog,
      "owned",
      "owned-webinar",
    );
    expect(editingWebinar.map((row) => row.type_id)).toContain("owned-webinar");
  });

  it("defaults sponsored create flow to in-person type", () => {
    expect(defaultSponsoredEventTypeId(catalog)).toBe("sponsored-in");
  });

  it("defaults sponsored subtype to Conference when available", () => {
    const withSubtypes: EventTypeRecord[] = [
      type("sponsored-in", "In-person", {
        ownership: "sponsored",
        sort_order: 1,
        format_key: "in_person",
      }, {
        subtypes_data: [
          { subtype_id: "st-conf", name: "Conference" },
          { subtype_id: "st-expo", name: "Expo" },
        ],
      }),
    ];
    expect(defaultSponsoredEventSubtypeId(withSubtypes)).toBe("st-conf");
    expect(defaultSubtypeIdForType(withSubtypes[0])).toBe("st-conf");
  });

  it("defaults subtype to first option when Conference is unavailable", () => {
    const withSubtypes: EventTypeRecord[] = [
      type("sponsored-in", "In-person", {
        ownership: "sponsored",
      }, {
        subtypes_data: [{ subtype_id: "st-expo", name: "Expo" }],
      }),
    ];
    expect(defaultSubtypeIdForType(withSubtypes[0])).toBe("st-expo");
  });

  it("infers Summit subtype from event name", () => {
    const withSubtypes: EventTypeRecord[] = [
      type("sponsored-in", "In-person", {
        ownership: "sponsored",
        format_key: "in_person",
      }, {
        subtypes_data: [
          { subtype_id: "st-conf", name: "Conference" },
          { subtype_id: "st-summit", name: "Summit" },
        ],
      }),
    ];
    expect(
      defaultSubtypeIdForType(withSubtypes[0], "SaaS Summit 2026"),
    ).toBe("st-summit");
    expect(
      defaultSponsoredEventSubtypeId(withSubtypes, "SaaS Summit 2026"),
    ).toBe("st-summit");
  });

  it("prefers AI event type hint over generic conference default", () => {
    const withSubtypes: EventTypeRecord[] = [
      type("sponsored-in", "In-person", {
        ownership: "sponsored",
        format_key: "in_person",
      }, {
        subtypes_data: [
          { subtype_id: "st-conf", name: "Conference" },
          { subtype_id: "st-expo", name: "Expo" },
        ],
      }),
    ];
    expect(
      defaultSubtypeIdForType(withSubtypes[0], "Industry Week", "Expo"),
    ).toBe("st-expo");
  });

  it("resolves sponsored type and subtype from AI/directory hints", () => {
    const catalog: EventTypeRecord[] = [
      type("sponsored-in", "In-person", {
        ownership: "sponsored",
        sort_order: 1,
        format_key: "in_person",
      }, {
        subtypes_data: [
          { subtype_id: "st-conf", name: "Conference" },
          { subtype_id: "st-summit", name: "Summit" },
        ],
      }),
      type("sponsored-virt", "Sponsored Virtual", {
        ownership: "sponsored",
        sort_order: 2,
        format_key: "virtual",
        label: "Virtual",
      }, {
        subtypes_data: [
          { subtype_id: "st-v-conf", name: "Conference" },
          { subtype_id: "st-v-summit", name: "Summit" },
        ],
      }),
    ];
    const resolved = resolveEventTypeSubtype(catalog, {
      participation: "sponsored",
      eventName: "Global SaaS Summit 2026",
      aiEventType: "Summit",
    });
    expect(resolved).toEqual({
      event_type: "sponsored-in",
      event_subtype: "st-summit",
    });

    const virtual = resolveEventTypeSubtype(catalog, {
      participation: "sponsored",
      format: "virtual",
      eventName: "Virtual SaaS Summit 2026",
      aiEventType: "Summit",
    });
    expect(virtual).toEqual({
      event_type: "sponsored-virt",
      event_subtype: "st-v-summit",
    });
  });

  it("filters out past discovered events client-side", () => {
    const today = new Date("2026-07-07T12:00:00Z");
    const rows = [
      { id: "1", start_date: "2026-05-01", end_date: "2026-05-03" },
      { id: "2", start_date: "2026-07-05", end_date: "2026-07-10" },
      { id: "3", start_date: "2026-09-01", end_date: null },
    ];
    expect(filterUpcomingDiscoveredEvents(rows, today).map((row) => row.id)).toEqual(
      ["2", "3"],
    );
  });

  it("keeps a legacy/custom selected type visible when editing", () => {
    const result = filterTypesForParticipation(catalog, "owned", "ws-trade");
    expect(result.map((row) => row.type_id)).toContain("ws-trade");
    expect(result.map((row) => row.type_id)).not.toContain("ws-conf");
  });
});

describe("applyEventPrefillToFormData", () => {
  const prefill = {
    name: "SaaS Summit 2026",
    allocated_budget: 24500,
    expected_revenue: 0,
    expected_leads: 45,
    expected_demo_bookings: 12,
    start_date: "2026-09-09",
    end_date: "2026-09-11",
  };

  it("skips goal metrics for sponsored event create prefill", () => {
    const merged = applyEventPrefillToFormData({}, prefill, "user@example.com", {
      event_participation: "sponsored",
    });

    expect(merged.name).toBe("SaaS Summit 2026");
    expect(merged.allocated_budget).toBeNull();
    expect(merged.expected_revenue).toBeNull();
    expect(merged.expected_leads).toBeNull();
    expect(merged.expected_demo_bookings).toBeNull();
  });

  it("keeps goal metrics for owned event create prefill", () => {
    const merged = applyEventPrefillToFormData({}, prefill, "user@example.com", {
      event_participation: "owned",
    });

    expect(merged.allocated_budget).toBe(24500);
    expect(merged.expected_revenue).toBe(0);
    expect(merged.expected_leads).toBe(45);
    expect(merged.expected_demo_bookings).toBe(12);
  });
});
