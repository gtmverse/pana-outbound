import { render } from "@testing-library/react";
import { DEFAULT_COLORS } from "../color-palettes";
import { IndividualCardActionFallback } from "../individualCardActions";
import { INDIVIDUAL_BUSINESS_CARD_TEMPLATES } from "../templates-config";
import type { BusinessCard } from "../types";
import { getTemplateComponent } from "./index";

const emptyCard: BusinessCard = {
  full_name: "",
  designation: "",
  company_name: "",
  phone_country_code: "",
  phone_number: "",
  work_email: "",
  website: "",
  address: "",
  bio: "",
  location: "",
  card_title: "",
  social_links: [],
  colors: DEFAULT_COLORS,
};

const filledCard: BusinessCard = {
  full_name: "Gowtham Ravi",
  designation: "Founder",
  company_name: "Gridapps",
  card_title: "Summit",
  bio: "Building calm tools",
  location: "Chennai",
  phone_country_code: "+1",
  phone_number: "9032332233",
  work_email: "gowtham@gridapps.ai",
  website: "gridapps.ai",
  address: "Anna Nagar",
  social_links: [
    { type: "linkedin", url: "https://linkedin.com/in/gowtham", label: "LinkedIn" },
    { type: "department", url: "Design, Product" },
  ],
  colors: DEFAULT_COLORS,
};

const LEFTOVER = [
  "Attendee",
  "Fieldnotes",
  "Available for work",
  "orbit works",
  "solana studio",
  "Ingoude",
  "My next chapter",
  "View resume",
  "Your school",
  "highradius",
  "Find the idea",
  "One step at a time",
  "Creative Designer",
  "Let's stay connected",
];

describe("individual business card templates", () => {
  const ids = INDIVIDUAL_BUSINESS_CARD_TEMPLATES.map((template) => template.id);

  it.each(ids)("%s renders an empty card without sample copy", (id) => {
    const Template = getTemplateComponent(id);
    const view = render(
      <Template form={{ ...emptyCard, layout_id: id }} qrValue="" colors={DEFAULT_COLORS} />,
    );
    const text = view.container.textContent || "";
    const html = view.container.innerHTML;
    for (const phrase of LEFTOVER) {
      expect(text.toLowerCase()).not.toContain(phrase.toLowerCase());
    }
    expect(html).not.toContain("/card-art/");
    expect(html).not.toContain("highradius");
  });

  it.each(ids)("%s renders the user's details", (id) => {
    const Template = getTemplateComponent(id);
    const view = render(
      <Template
        form={{ ...filledCard, layout_id: id }}
        qrValue="https://olai.example/card"
        colors={DEFAULT_COLORS}
      />,
    );
    const text = view.container.textContent || "";
    expect(text).toContain("Gowtham");
    expect(view.container.querySelector("a, button")).toBeTruthy();
  });

  it.each(ids)("%s shows Save contact and a lead button for the individual plan", (id) => {
    const Template = getTemplateComponent(id);
    const form = { ...filledCard, layout_id: id };
    const view = render(
      <>
        <Template
          form={form}
          qrValue="https://olai.example/card"
          colors={DEFAULT_COLORS}
          requireCardActions
        />
        <IndividualCardActionFallback layoutId={id} form={form} colors={DEFAULT_COLORS} />
      </>,
    );
    const text = (view.container.textContent || "").toLowerCase();
    expect(text).toMatch(/save/);
    expect(view.container.querySelector("[data-card-qr]")).toBeTruthy();
    const connectButtons = [...view.container.querySelectorAll("button")].filter((button) =>
      (button.textContent || "").trim().toLowerCase().startsWith("connect"),
    );
    expect(connectButtons).toHaveLength(0);
  });

  it.each(ids)("%s shows Connect once when the lead form is on", (id) => {
    const Template = getTemplateComponent(id);
    const form = {
      ...filledCard,
      layout_id: id,
      lead_capture: { enabled: true, cta_label: "Connect", fields: [] },
    };
    const view = render(
      <>
        <Template
          form={form}
          qrValue="https://olai.example/card"
          colors={DEFAULT_COLORS}
          requireCardActions
        />
        <IndividualCardActionFallback layoutId={id} form={form} colors={DEFAULT_COLORS} />
      </>,
    );
    const connectButtons = [...view.container.querySelectorAll("button")].filter((button) =>
      (button.textContent || "").replace(/\s+/g, " ").trim().toLowerCase().startsWith("connect"),
    );
    expect(connectButtons).toHaveLength(1);
    expect((view.container.textContent || "").toLowerCase()).toMatch(/save/);
  });
});
