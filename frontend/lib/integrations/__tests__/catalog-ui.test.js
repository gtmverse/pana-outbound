import {
  catalogToDisplayItems,
  isPerUserProvider,
  mapCatalogCategory,
} from "../catalog-ui";

describe("catalog-ui", () => {
  it("maps scheduling category to calendar sidebar id", () => {
    expect(mapCatalogCategory("scheduling")).toBe("calendar");
    expect(mapCatalogCategory("crm")).toBe("crm");
    expect(mapCatalogCategory("other")).toBe("communication");
  });

  it("shows Slack under alerts and notifications", () => {
    const items = catalogToDisplayItems([
      {
        key: "slack",
        name: "Slack",
        category: "communication",
        logo_url: "/integrations/slack.svg",
        auth_type: "oauth2",
        tier: 2,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
      {
        key: "teams",
        name: "Microsoft Teams",
        category: "communication",
        logo_url: "/integrations/teams.svg",
        auth_type: "oauth2",
        tier: 2,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
    ]);

    expect(items.map((item) => item.id)).toEqual(["slack", "teams"]);
    expect(items.every((item) => item.category === "communication")).toBe(true);
  });

  it("shows LinkedIn under campaign category and not communication", () => {
    const items = catalogToDisplayItems([
      {
        key: "linkedin",
        name: "LinkedIn",
        category: "campaign",
        logo_url: "/integrations/linkedin.svg",
        auth_type: "credentials",
        tier: 1,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
    ]);

    expect(items[0].id).toBe("linkedin");
    expect(items[0].category).toBe("campaign");
    expect(items[0].category).not.toBe("communication");
  });

  it("builds display items from enabled catalog providers", () => {
    const items = catalogToDisplayItems([
      {
        key: "calendly",
        name: "Calendly",
        category: "scheduling",
        logo_url: "",
        auth_type: "oauth2",
        tier: 4,
        cardinality: "one_per_user",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
      {
        key: "disabled",
        name: "Disabled",
        category: "crm",
        logo_url: "",
        auth_type: "oauth2",
        tier: 1,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: false,
      },
    ]);

    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("calendly");
    expect(items[0].category).toBe("calendar");
    expect(items[0].logoUrl).toBeDefined();
  });

  it("excludes mailbox catalog keys from display", () => {
    const items = catalogToDisplayItems([
      {
        key: "gmail-mailbox",
        name: "Gmail Mailbox",
        category: "email",
        logo_url: "",
        auth_type: "oauth2",
        tier: 2,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
      {
        key: "outlook-mailbox",
        name: "Outlook Mailbox",
        category: "email",
        logo_url: "",
        auth_type: "oauth2",
        tier: 2,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
      {
        key: "hubspot",
        name: "HubSpot",
        category: "crm",
        logo_url: "",
        auth_type: "oauth2",
        tier: 3,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
    ]);

    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("hubspot");
  });

  it("hides gmail-mailbox and outlook-mailbox catalog cards", () => {
    const items = catalogToDisplayItems([
      {
        key: "gmail-mailbox",
        name: "Gmail Mailbox",
        category: "email",
        logo_url: "",
        auth_type: "oauth2",
        tier: 2,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
      {
        key: "outlook-mailbox",
        name: "Outlook Mailbox",
        category: "email",
        logo_url: "",
        auth_type: "oauth2",
        tier: 2,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
      {
        key: "hubspot",
        name: "HubSpot",
        category: "crm",
        logo_url: "",
        auth_type: "oauth2",
        tier: 3,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
    ]);

    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("hubspot");
  });

  it("uses client logos and descriptions for Teams", () => {
    const items = catalogToDisplayItems([
      {
        key: "teams",
        name: "Microsoft Teams",
        category: "communication",
        logo_url: "/integrations/teams.svg",
        auth_type: "oauth2",
        tier: 2,
        cardinality: "one_per_workspace",
        capabilities: [],
        config_schema: {},
        enabled: true,
      },
    ]);

    expect(items[0].logoUrl).toBe("/images/teams-logo.svg");
    expect(items[0].description).toContain("Microsoft Teams channel");
    expect(items[0].icon).toBe("💬");
  });

  it("treats google calendar and microsoft calendar as per-user, calendly as workspace-wide", () => {
    expect(isPerUserProvider("calendly")).toBe(false);
    expect(isPerUserProvider("google-calendar")).toBe(true);
    expect(isPerUserProvider("microsoft-calendar")).toBe(true);
    expect(isPerUserProvider("hubspot")).toBe(false);
    expect(isPerUserProvider("teams")).toBe(false);
  });
});
