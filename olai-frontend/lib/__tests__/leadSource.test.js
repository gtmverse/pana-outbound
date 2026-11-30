import {
  getLeadAttributionValue,
  formatReferrerForDisplay,
  isLeadAttributionColumn,
} from "../leadSource";

describe("lead attribution helpers", () => {
  const lead = {
    raw_payload: {
      attribution: {
        utm_campaign: "booth-q1",
        utm_id: "123",
        referrer: "https://customer.com/pricing",
      },
    },
  };

  it("reads attribution values from raw_payload", () => {
    expect(getLeadAttributionValue(lead, "utm_campaign")).toBe("booth-q1");
    expect(getLeadAttributionValue(lead, "utm_term")).toBe("");
  });

  it("recognizes attribution column ids", () => {
    expect(isLeadAttributionColumn("utm_campaign")).toBe(true);
    expect(isLeadAttributionColumn("name")).toBe(false);
  });

  it("shortens referrer to hostname", () => {
    expect(formatReferrerForDisplay("https://customer.com/pricing")).toEqual({
      short: "customer.com",
      full: "https://customer.com/pricing",
    });
  });
});
