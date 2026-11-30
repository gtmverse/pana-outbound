import { getNewTemplateDefaultName } from "./templates-config";
import { BusinessCardConfiguration } from "./types";

describe("getNewTemplateDefaultName", () => {
  it("returns 'Default Template' when there are no existing templates", () => {
    expect(getNewTemplateDefaultName([])).toBe("Default Template");
    expect(getNewTemplateDefaultName(null)).toBe("Default Template");
    expect(getNewTemplateDefaultName(undefined)).toBe("Default Template");
  });

  it("returns 'Template 1' when only the 1st template (Default Template) exists", () => {
    const templates: Partial<BusinessCardConfiguration>[] = [
      { id: "1", name: "Default Template" },
    ];
    expect(
      getNewTemplateDefaultName(templates as BusinessCardConfiguration[]),
    ).toBe("Template 1");
  });

  it("returns 'Template 2' when Default Template and Template 1 exist", () => {
    const templates: Partial<BusinessCardConfiguration>[] = [
      { id: "1", name: "Default Template" },
      { id: "2", name: "Template 1" },
    ];
    expect(
      getNewTemplateDefaultName(templates as BusinessCardConfiguration[]),
    ).toBe("Template 2");
  });

  it("returns 'Template 3' when Default Template, Template 1, and Template 2 exist", () => {
    const templates: Partial<BusinessCardConfiguration>[] = [
      { id: "1", name: "Default Template" },
      { id: "2", name: "Template 1" },
      { id: "3", name: "Template 2" },
    ];
    expect(
      getNewTemplateDefaultName(templates as BusinessCardConfiguration[]),
    ).toBe("Template 3");
  });

  it("handles custom non-numbered template names correctly", () => {
    const templates: Partial<BusinessCardConfiguration>[] = [
      { id: "1", name: "Default Template" },
      { id: "2", name: "Custom Brand" },
    ];
    expect(
      getNewTemplateDefaultName(templates as BusinessCardConfiguration[]),
    ).toBe("Template 2");
  });
});
