import { formIdFromEvent } from "./eventRegistrationForm";

const FORM_ID = "c1b8bf92-25b3-48f8-a662-fbebf168ddb3";

describe("formIdFromEvent", () => {
  it("reads the landing page setting first", () => {
    expect(
      formIdFromEvent({ landing_page: { registration_form_id: FORM_ID } }),
    ).toBe(FORM_ID);
  });

  it("falls back to a form_id inside the landing document", () => {
    // Events wired up before registration_form_id existed only carry the id on
    // the section, so ignoring the document reads them as having no form.
    expect(
      formIdFromEvent({
        landing_page: { enabled: true },
        landing_document: {
          sections: [
            { type: "hero", props: {} },
            { type: "registration", props: { form_id: FORM_ID } },
          ],
        },
      }),
    ).toBe(FORM_ID);
  });

  it("prefers the landing page setting over the document", () => {
    expect(
      formIdFromEvent({
        landing_page: { registration_form_id: FORM_ID },
        landing_document: { sections: [{ props: { form_id: "other-id" } }] },
      }),
    ).toBe(FORM_ID);
  });

  it("falls back to an expanded registration_form", () => {
    expect(formIdFromEvent({ registration_form: { id: FORM_ID } })).toBe(FORM_ID);
  });

  it("returns null when no form is linked", () => {
    expect(formIdFromEvent({ landing_page: { enabled: true } })).toBeNull();
    expect(formIdFromEvent({ landing_document: { sections: [] } })).toBeNull();
    expect(formIdFromEvent({})).toBeNull();
  });

  it("survives the shapes the API actually returns", () => {
    // landing_page and landing_document are free-form JSON columns, so a fresh
    // event sends {} and an older one can send null for either.
    expect(formIdFromEvent(null)).toBeNull();
    expect(formIdFromEvent(undefined)).toBeNull();
    expect(formIdFromEvent({ landing_page: null, landing_document: null })).toBeNull();
    expect(formIdFromEvent({ landing_document: { sections: null } })).toBeNull();
    expect(
      formIdFromEvent({ landing_document: { sections: [null, { props: null }] } }),
    ).toBeNull();
  });

  it("stringifies a non-string id", () => {
    expect(formIdFromEvent({ landing_page: { registration_form_id: 42 } })).toBe("42");
  });
});
