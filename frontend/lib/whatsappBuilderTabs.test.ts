import { nextTabAfter, tabOrderFor } from "./whatsappBuilderTabs";

describe("tabOrderFor", () => {
  it("puts the sequence first for a registration campaign", () => {
    // Nobody picks this audience — submitting the form is what joins it.
    expect(tabOrderFor("form_submitted")).toEqual([
      "config",
      "sequence",
      "audience",
      "analytics",
    ]);
  });

  it("puts the audience first for an RSVP campaign", () => {
    // The invitation is addressed to people chosen by hand, so choosing them
    // is the first decision, not the second.
    expect(tabOrderFor("rsvp_accepted")).toEqual([
      "config",
      "audience",
      "sequence",
      "analytics",
    ]);
  });

  it("falls back to the registration order for a campaign with no trigger yet", () => {
    expect(tabOrderFor(undefined)).toEqual(tabOrderFor("form_submitted"));
    expect(tabOrderFor(null)).toEqual(tabOrderFor("form_submitted"));
  });

  it("lists every tab exactly once, whichever order", () => {
    for (const trigger of ["form_submitted", "rsvp_accepted"]) {
      const order = tabOrderFor(trigger);
      expect(new Set(order).size).toBe(4);
    }
  });
});

describe("nextTabAfter", () => {
  it("sends an RSVP organiser to the audience after the config", () => {
    // The step that campaign cannot run without: nobody is enrolled until
    // somebody is picked by hand. The button used to skip straight past it.
    expect(nextTabAfter("config", "rsvp_accepted")).toBe("audience");
  });

  it("sends a registration organiser to the sequence after the config", () => {
    expect(nextTabAfter("config", "form_submitted")).toBe("sequence");
  });

  it("follows the rest of each order", () => {
    expect(nextTabAfter("audience", "rsvp_accepted")).toBe("sequence");
    expect(nextTabAfter("sequence", "rsvp_accepted")).toBe("analytics");

    expect(nextTabAfter("sequence", "form_submitted")).toBe("audience");
    expect(nextTabAfter("audience", "form_submitted")).toBe("analytics");
  });

  it("stops at the last tab", () => {
    expect(nextTabAfter("analytics", "rsvp_accepted")).toBeNull();
    expect(nextTabAfter("analytics", "form_submitted")).toBeNull();
  });

  it("never names the tab you are already on", () => {
    for (const trigger of ["form_submitted", "rsvp_accepted"]) {
      for (const tab of tabOrderFor(trigger)) {
        expect(nextTabAfter(tab, trigger)).not.toBe(tab);
      }
    }
  });

  it("walks the whole order from the first tab to the last", () => {
    for (const trigger of ["form_submitted", "rsvp_accepted"]) {
      const walked = ["config"];
      let cursor = nextTabAfter("config", trigger);
      while (cursor) {
        walked.push(cursor);
        cursor = nextTabAfter(cursor, trigger);
      }
      expect(walked).toEqual(tabOrderFor(trigger));
    }
  });
});
