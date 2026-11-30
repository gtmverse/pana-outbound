import {
  LEAD_IMPORT_STANDARD_FIELD_OPTIONS,
  validateColumnMapping,
} from "../../lib/lead-import-fields";

describe("validateColumnMapping", () => {
  it("accepts First Name + Company without email", () => {
    expect(
      validateColumnMapping({ "First Name": "first_name", Company: "company" }),
    ).toBeNull();
  });

  it("accepts Full Name in place of First Name", () => {
    expect(
      validateColumnMapping({ Name: "display_name", Org: "company" }),
    ).toBeNull();
  });

  it("requires Company", () => {
    expect(
      validateColumnMapping({ "First Name": "first_name", Email: "email" }),
    ).toMatch(/Company/);
  });

  it("requires First Name or Full Name", () => {
    expect(
      validateColumnMapping({ Company: "company", Email: "email" }),
    ).toMatch(/First Name/);
  });

  it("no longer accepts email alone", () => {
    expect(validateColumnMapping({ Email: "email" })).not.toBeNull();
  });

  it("ignores columns set to Don't import", () => {
    expect(
      validateColumnMapping({ "First Name": "first_name", Company: "__none__" }),
    ).toMatch(/Company/);
  });
});

describe("LEAD_IMPORT_STANDARD_FIELD_OPTIONS", () => {
  it("marks First Name and Company required, Email and Phone optional", () => {
    const required = LEAD_IMPORT_STANDARD_FIELD_OPTIONS.filter((f) => f.required).map(
      (f) => f.value,
    );
    expect(required.sort()).toEqual(["company", "first_name"]);
  });
});
