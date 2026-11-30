import {
  applyPersistedLeadEnrichment,
  contactEnrichErrorMessage,
  contactEnrichSuccessMessage,
  hasLeadContactValue,
  hasLeadEnrichMatchKeys,
} from "../leadContactEnrich";

describe("hasLeadEnrichMatchKeys", () => {
  it("requires at least one identity hint", () => {
    expect(hasLeadEnrichMatchKeys({})).toBe(false);
    expect(hasLeadEnrichMatchKeys({ first_name: "Jane", company: "Acme" })).toBe(
      true,
    );
    expect(hasLeadEnrichMatchKeys({ linkedin_url: "https://linkedin.com/in/j" })).toBe(
      true,
    );
  });
});

describe("applyPersistedLeadEnrichment", () => {
  it("fills empty email and phone without clearing existing fields", () => {
    const lead = {
      id: "1",
      email: "",
      phone: "",
      company: "Acme",
      job_title: "VP",
    };
    const next = applyPersistedLeadEnrichment(lead, {
      email: "jane@acme.com",
      phone: "+15551234567",
      company: "",
    });
    expect(next.email).toBe("jane@acme.com");
    expect(next.phone).toBe("+15551234567");
    expect(next.company).toBe("Acme");
    expect(next.job_title).toBe("VP");
  });

  it("applies only the focused contact field", () => {
    const lead = {
      id: "1",
      email: "",
      phone: "",
      company: "Acme",
    };
    const payload = {
      email: "jane@acme.com",
      phone: "+15551234567",
      company: "Other Co",
    };
    expect(applyPersistedLeadEnrichment(lead, payload, "email")).toEqual({
      ...lead,
      email: "jane@acme.com",
    });
    expect(applyPersistedLeadEnrichment(lead, payload, "phone")).toEqual({
      ...lead,
      phone: "+15551234567",
    });
  });
});

describe("contactEnrichSuccessMessage", () => {
  it("describes email, phone, and pending phone webhook", () => {
    expect(hasLeadContactValue("  ")).toBe(false);
    expect(
      contactEnrichSuccessMessage({
        missingEmail: true,
        missingPhone: true,
        email: "jane@acme.com",
        phone: "+1",
      }),
    ).toBe("Email and phone found");
    expect(
      contactEnrichSuccessMessage({
        missingEmail: true,
        missingPhone: true,
        email: "jane@acme.com",
        phonePending: true,
      }),
    ).toBe("Email found. Phone may arrive shortly.");
    expect(
      contactEnrichSuccessMessage({
        missingEmail: false,
        missingPhone: true,
        phonePending: true,
      }),
    ).toBe("Looking up phone number. It may appear shortly.");
    expect(
      contactEnrichSuccessMessage({
        focus: "phone",
        missingEmail: false,
        missingPhone: true,
        phoneWebhookUnreachable: true,
      }),
    ).toBe("No phone number found");
    expect(
      contactEnrichSuccessMessage({
        focus: "phone",
        missingEmail: false,
        missingPhone: true,
      }),
    ).toBe(
      "No phone number found. Turn on Find phone numbers in Settings → General.",
    );
    expect(
      contactEnrichSuccessMessage({
        focus: "phone",
        missingEmail: false,
        missingPhone: true,
        phoneRevealRequested: true,
      }),
    ).toBe("No phone number found");
    expect(
      contactEnrichSuccessMessage({
        focus: "email",
        missingEmail: true,
        missingPhone: true,
        email: "jane@acme.com",
        phone: "+1",
      }),
    ).toBe("Email found");
  });
});

describe("contactEnrichErrorMessage", () => {
  it("maps Apollo no-person errors to the focused field", () => {
    expect(
      contactEnrichErrorMessage(
        "phone",
        "No enrichment data found for the provided details in Apollo.io",
      ),
    ).toBe("No phone number found");
    expect(
      contactEnrichErrorMessage(
        "email",
        "No enrichment data found for the provided details in Apollo.io",
      ),
    ).toBe("No email address found");
    expect(contactEnrichErrorMessage("phone", "Network down")).toBe(
      "Network down",
    );
  });
});
