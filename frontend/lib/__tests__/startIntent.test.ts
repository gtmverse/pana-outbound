import { detectBrief, detectIntent, looksLikeEvent } from "../startIntent";

describe("detectIntent", () => {
  it("treats a plain description as a people search", () => {
    expect(detectIntent("Heads of Sales at 50-500 person SaaS companies in the US")).toEqual({ intent: "search", url: "" });
    expect(detectIntent("")).toEqual({ intent: "search", url: "" });
  });

  it("sends a company domain or URL to website analysis", () => {
    expect(detectIntent("stripe.com")).toEqual({ intent: "website", url: "stripe.com" });
    expect(detectIntent(" https://www.acme.io/pricing ")).toEqual({ intent: "website", url: "https://www.acme.io/pricing" });
    expect(detectIntent("liveperson.com").intent).toBe("website");
  });

  it("sends event pages to the event flow", () => {
    expect(detectIntent("fieldmarketingforum.com/2027").intent).toBe("event");
    expect(detectIntent("lu.ma/ai-founders-dinner").intent).toBe("event");
    expect(detectIntent("saastr.com/annual").intent).toBe("event");
    expect(detectIntent("https://web-summit.com").intent).toBe("event");
  });

  it("finds the event page inside a short sentence", () => {
    expect(detectIntent("People attending saastr.com/annual next month")).toEqual({ intent: "event", url: "saastr.com/annual" });
  });

  it("keeps sentences that mention a website as a search", () => {
    expect(detectIntent("Agencies in the UK with a free trial button on their website").intent).toBe("search");
    expect(detectIntent("Companies like stripe.com in Europe hiring SDRs").intent).toBe("search");
  });
});

describe("looksLikeEvent", () => {
  it("ignores event words hidden inside a longer label", () => {
    expect(looksLikeEvent("eventually.io")).toBe(false);
    expect(looksLikeEvent("events.acme.com")).toBe(true);
  });
});

describe("detectBrief", () => {
  it("reads a link as the website or the event", () => {
    expect(detectBrief("acme.io")).toEqual({ kind: "website", url: "acme.io" });
    expect(detectBrief("fieldmarketingforum.com/2027").kind).toBe("event");
  });

  it("reads a short event name as an event to look up", () => {
    expect(detectBrief("Field Marketing Forum 2027")).toEqual({ kind: "event", url: "" });
    expect(detectBrief("SaaStr Annual").kind).toBe("event");
  });

  it("reads anything else as what you sell", () => {
    expect(detectBrief("We help dental clinics in the UK fill empty slots with SMS reminders.").kind).toBe("description");
    expect(detectBrief("").kind).toBe("website");
  });
});
