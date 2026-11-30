import {
  filterObjectivesForEventGoals,
  keyResultsFromObjectives,
  type ApiObjective,
} from "./eventGoals";

function objective(
  id: string,
  name: string,
  opts: Partial<ApiObjective> = {},
): ApiObjective {
  return {
    id,
    key: opts.key ?? id,
    name,
    key_results: opts.key_results ?? [],
    is_system_default: opts.is_system_default,
    slug: opts.slug,
    description: opts.description,
  };
}

describe("filterObjectivesForEventGoals", () => {
  const catalog: ApiObjective[] = [
    objective("sys-1", "Demand Generation", {
      key: "demand_generation",
      is_system_default: true,
      key_results: [{ id: "kr-1", key: "generate_leads", name: "Generate Leads" }],
    }),
    objective("ws-demo-1", "Field Marketing", {
      description: "Demo seed category",
      key_results: [],
    }),
    objective("ws-demo-2", "Product & Community", {
      description: "Demo seed category",
      key_results: [],
    }),
    objective("ws-custom", "Partner Summit", {
      key_results: [{ id: "kr-2", key: "pipeline", name: "Pipeline" }],
    }),
  ];

  it("shows system objectives and all workspace custom objectives", () => {
    const result = filterObjectivesForEventGoals(catalog);
    expect(result.map((row) => row.name)).toEqual([
      "Demand Generation",
      "Field Marketing",
      "Product & Community",
      "Partner Summit",
    ]);
  });

  it("keeps a selected legacy objective visible even without key results", () => {
    const result = filterObjectivesForEventGoals(catalog, {
      "ws-demo-1": [],
    });
    expect(result.map((row) => row.id)).toContain("ws-demo-1");
    expect(result.map((row) => row.id)).toContain("ws-demo-2");
  });
});

describe("keyResultsFromObjectives", () => {
  it("flattens active key results with parent objective metadata", () => {
    const objectives: ApiObjective[] = [
      objective("obj-1", "Demand Generation", {
        is_system_default: true,
        key_results: [
          { id: "kr-1", key: "leads", name: "Generate Leads" },
          { id: "kr-2", key: "mqls", name: "Generate MQLs", is_active: false },
        ],
      }),
      objective("obj-2", "Custom", {
        key_results: [{ id: "kr-3", key: "pipe", name: "Pipeline" }],
      }),
    ];
    const rows = keyResultsFromObjectives(objectives);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      id: "kr-1",
      name: "Generate Leads",
      objective_id: "obj-1",
      objective_name: "Demand Generation",
      objective_is_system_default: true,
    });
    expect(rows[1]).toMatchObject({
      id: "kr-3",
      objective_name: "Custom",
      objective_is_system_default: undefined,
    });
  });
});
