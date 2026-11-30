import { splitStrongRelated, strongCount } from "@/lib/discoverStrongMatches";

describe("discoverStrongMatches", () => {
  test("uses strong_count when the response includes it", () => {
    expect(
      strongCount({
        strong_count: 2,
        results: [{ strong: true }, { strong: true }, { strong: true }],
      }),
    ).toBe(2);
  });

  test("counts strong flags when strong_count is missing", () => {
    expect(
      strongCount({
        results: [{ strong: true }, { strong: false }, { name: "plain" }],
      }),
    ).toBe(1);
  });

  test("does not fall back to the row count", () => {
    expect(strongCount({ strong_count: 0, results: [{}, {}, {}] })).toBe(0);
    expect(strongCount({ results: [{}, {}, {}] })).toBe(0);
  });

  test("related rows keep API order", () => {
    const { strong, related } = splitStrongRelated([
      { id: "s1", strong: true },
      { id: "r1", strong: false },
      { id: "s2", strong: true },
      { id: "r2" },
    ]);
    expect(strong.map((row) => row.id)).toEqual(["s1", "s2"]);
    expect(related.map((row) => row.id)).toEqual(["r1", "r2"]);
  });
});
