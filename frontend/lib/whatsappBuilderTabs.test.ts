import { nextTabAfter, tabOrderFor } from "./whatsappBuilderTabs";

describe("tabOrderFor", () => {
  it("builds the sequence before choosing the audience, whatever the entry mode", () => {
    for (const trigger of ["audience", "manual_enrollment", undefined, null]) {
      expect(tabOrderFor(trigger)).toEqual(["config", "sequence", "audience", "analytics"]);
    }
  });
});

describe("nextTabAfter", () => {
  it("walks the tabs in order", () => {
    expect(nextTabAfter("config", "manual_enrollment")).toBe("sequence");
    expect(nextTabAfter("sequence", "manual_enrollment")).toBe("audience");
    expect(nextTabAfter("audience", "audience")).toBe("analytics");
  });

  it("returns null after the last tab", () => {
    expect(nextTabAfter("analytics", "audience")).toBeNull();
  });
});
