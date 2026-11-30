import { describe, expect, it } from "vitest";
import {
  extractIcpFromPrompt,
  mergeIcpFillEmpty,
  hasIcpPatchFields,
} from "./extractIcpFromPrompt";

describe("extractIcpFromPrompt", () => {
  it("extracts industry, region, and budget", () => {
    const patch = extractIcpFromPrompt(
      "SaaS conferences in Europe under $20k booth budget",
    );
    expect(patch.primary_industry).toBe("SaaS");
    expect(patch.preferred_regions).toContain("Europe");
    expect(patch.per_event_budget_ceiling).toBe(20000);
  });

  it("extracts roles and company size", () => {
    const patch = extractIcpFromPrompt(
      "Suggest events where my ICP includes HR Directors at enterprises with 500+ employees",
    );
    expect(patch.target_job_titles?.length).toBeGreaterThan(0);
    expect(patch.company_size_range?.min).toBe(500);
  });
});

describe("mergeIcpFillEmpty", () => {
  it("only fills empty fields", () => {
    const patch = mergeIcpFillEmpty(
      { primary_industry: "FinTech", preferred_regions: [] },
      {
        primary_industry: "SaaS",
        preferred_regions: ["Europe"],
        per_event_budget_ceiling: 8000,
      },
    );
    expect(patch.primary_industry).toBeUndefined();
    expect(patch.preferred_regions).toEqual(["Europe"]);
    expect(patch.per_event_budget_ceiling).toBe(8000);
    expect(hasIcpPatchFields(patch)).toBe(true);
  });
});
