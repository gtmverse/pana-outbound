import {
  EVENT_LEAD_TABLE_COLUMNS,
  buildVisibleEventLeadColumns,
  defaultEventLeadColumnState,
  deselectOptionalEventLeadColumns,
  mergeEventLeadColumnState,
  selectAllEventLeadColumns,
  toggleEventLeadColumnVisibility,
} from "@/lib/event-leads-table-columns";

describe("event leads table columns", () => {
  test("defaults keep name visible and hide optional columns", () => {
    const state = defaultEventLeadColumnState();
    expect(state.visibility.name).toBe(true);
    expect(state.order).toContain("name");
    expect(state.order).toContain("company");
    expect(state.order).toContain("email");
    expect(state.visibility.job_title).toBe(false);
    expect(state.visibility.tags).toBe(false);
    expect(state.order).not.toContain("job_title");
  });

  test("toggle hides optional columns and cannot hide name", () => {
    const start = defaultEventLeadColumnState();
    const hidden = toggleEventLeadColumnVisibility(
      start,
      "company",
      false,
      EVENT_LEAD_TABLE_COLUMNS,
    );
    expect(hidden.visibility.company).toBe(false);
    expect(hidden.order).not.toContain("company");

    const blocked = toggleEventLeadColumnVisibility(
      hidden,
      "name",
      false,
      EVENT_LEAD_TABLE_COLUMNS,
    );
    expect(blocked.visibility.name).toBe(true);
  });

  test("select all then deselect optional leaves required columns", () => {
    const start = defaultEventLeadColumnState();
    const all = selectAllEventLeadColumns(start, EVENT_LEAD_TABLE_COLUMNS);
    expect(all.visibility.job_title).toBe(true);
    const required = deselectOptionalEventLeadColumns(
      all,
      EVENT_LEAD_TABLE_COLUMNS,
    );
    expect(required.visibility.name).toBe(true);
    expect(required.visibility.company).toBe(false);
    expect(required.order).toEqual(["name"]);
  });

  test("merge adds new columns without dropping existing layout", () => {
    const start = defaultEventLeadColumnState();
    const extra = [
      ...EVENT_LEAD_TABLE_COLUMNS,
      {
        id: "custom:vip",
        label: "VIP",
        alwaysVisible: false,
        defaultVisible: false,
      },
    ];
    const merged = mergeEventLeadColumnState(start, extra);
    expect(merged.visibility.name).toBe(true);
    expect(merged.visibility.company).toBe(true);
    expect(merged.visibility["custom:vip"]).toBe(false);
    expect(merged.order).not.toContain("custom:vip");
  });

  test("visible columns respect custom labels and order", () => {
    const start = defaultEventLeadColumnState();
    const next = {
      ...start,
      order: ["name", "email", "company"],
      labels: { email: "Work email" },
    };
    const visible = buildVisibleEventLeadColumns(
      EVENT_LEAD_TABLE_COLUMNS,
      next.visibility,
      next.order,
      next.labels,
    );
    const ids = visible.map((c) => c.id);
    expect(ids.indexOf("name")).toBeLessThan(ids.indexOf("email"));
    expect(ids.indexOf("email")).toBeLessThan(ids.indexOf("company"));
    const email = visible.find((c) => c.id === "email");
    expect(email?.label).toBe("Work email");
    expect(email?.originalLabel).toBe("Email");
  });

  test("core columns expose backend sort fields", () => {
    const sortById = Object.fromEntries(
      EVENT_LEAD_TABLE_COLUMNS.filter((c) => c.sortField).map((c) => [
        c.id,
        c.sortField,
      ]),
    );
    expect(sortById).toMatchObject({
      name: "display_name",
      company: "company",
      job_title: "job_title",
      email: "email",
      phone: "phone",
      source: "source",
      lead_score: "lead_score",
      status: "status",
      captured_at: "captured_at",
      created_at: "created_at",
      updated_at: "updated_at",
    });
  });
});
