import {
  getLeadAttributionValue,
  formatReferrerForDisplay,
  isLeadAttributionColumn,
  leadSourceLabel,
  leadSourcePillClass,
} from "../leadSource";

describe("lead attribution helpers", () => {
  const lead = {
    raw_payload: {
      attribution: {
        utm_campaign: "outbound-q1",
        utm_id: "123",
        referrer: "https://customer.com/pricing",
      },
    },
  };

  it("reads attribution values from raw_payload", () => {
    expect(getLeadAttributionValue(lead, "utm_campaign")).toBe("outbound-q1");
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

  it("formats lead source label with default or dynamic sourceMap", () => {
    expect(leadSourceLabel("demo_booking")).toBe("Demo Booking");
    expect(leadSourceLabel("google_meet")).toBe("Google Meet");
    expect(leadSourceLabel(null)).toBe("—");

    const customMap = new Map([["custom_api_source", "Custom API Source"]]);
    expect(leadSourceLabel("custom_api_source", null, null, customMap)).toBe(
      "Custom API Source",
    );
  });

  it("returns appropriate pill styling for different sources", () => {
    expect(leadSourcePillClass("hubspot")).toContain("text-orange-700");
    expect(leadSourcePillClass("salesforce")).toContain("text-blue-700");
    expect(leadSourcePillClass("zoho-crm")).toContain("text-red-700");
    expect(leadSourcePillClass("crm")).toContain("text-primary");
    expect(leadSourcePillClass("manual")).toContain("text-gray-700");
  });
});
