import {
  findEnrichConflicts,
  hasEnrichValue,
  mergeEnrichFields,
  valuesEquivalent,
} from "../mergeEnrichFields";

describe("mergeEnrichFields", () => {
  it("treats empty enrich strings as missing", () => {
    expect(hasEnrichValue("")).toBe(false);
    expect(hasEnrichValue("   ")).toBe(false);
    expect(hasEnrichValue(null)).toBe(false);
    expect(hasEnrichValue("Acme")).toBe(true);
  });

  it("keeps form values when enrich returns empty strings", () => {
    const formData = {
      company: "Acme Corp",
      job_title: "VP Sales",
      phone: "+14155550100",
    };
    const enriched = {
      company: "",
      job_title: "",
      phone: "",
      linkedin_url: "https://linkedin.com/in/jane",
    };

    const result = mergeEnrichFields(formData, enriched);

    expect(result.updates).toEqual({
      linkedin_url: "https://linkedin.com/in/jane",
    });
    expect(result.filled).toBe(1);
    expect(result.conflicts).toEqual([]);
  });

  it("fills empty form fields from enrich", () => {
    const formData = { company: "", job_title: "Director" };
    const enriched = { company: "Acme Inc", job_title: "VP Sales" };

    const result = mergeEnrichFields(formData, enriched);

    expect(result.updates).toEqual({ company: "Acme Inc" });
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].key).toBe("job_title");
  });

  it("fills empty photo_url from enrich", () => {
    const formData = { email: "jane@acme.com", photo_url: "" };
    const enriched = {
      email: "jane@acme.com",
      photo_url: "https://cdn.example.com/jane.jpg",
    };

    const result = mergeEnrichFields(formData, enriched);

    expect(result.updates.photo_url).toBe("https://cdn.example.com/jane.jpg");
    expect(result.conflicts).toEqual([]);
  });

  it("fills empty email from enrich when only name and company were known", () => {
    const formData = {
      email: "",
      first_name: "Jane",
      last_name: "Doe",
      company: "Acme Inc",
    };
    const enriched = {
      email: "jane@acme.com",
      first_name: "Jane",
      last_name: "Doe",
      company: "Acme Inc",
      phone: "+15551234567",
    };

    const result = mergeEnrichFields(formData, enriched);

    expect(result.updates.email).toBe("jane@acme.com");
    expect(result.updates.phone).toBe("+15551234567");
    expect(result.conflicts).toEqual([]);
  });

  it("detects conflicts when both sides differ", () => {
    const conflicts = findEnrichConflicts(
      { company: "Acme Corp" },
      { company: "Acme Corporation" },
    );

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      key: "company",
      formValue: "Acme Corp",
      enrichValue: "Acme Corporation",
    });
  });

  it("defaults conflicts to keeping form unless resolved", () => {
    const formData = { company: "Acme Corp" };
    const enriched = { company: "Acme Corporation", city: "Boston" };

    const withoutResolution = mergeEnrichFields(formData, enriched);
    expect(withoutResolution.updates).toEqual({ city: "Boston" });

    const withEnrich = mergeEnrichFields(formData, enriched, {
      company: "enrich",
    });
    expect(withEnrich.updates).toEqual({
      company: "Acme Corporation",
      city: "Boston",
    });
  });

  it("treats equivalent values as unchanged", () => {
    expect(valuesEquivalent("Acme", " acme ")).toBe(true);

    const result = mergeEnrichFields(
      { company: "Acme Corp" },
      { company: "acme corp" },
    );

    expect(result.updates).toEqual({});
    expect(result.conflicts).toEqual([]);
  });
});
