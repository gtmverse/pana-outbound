import { render, screen } from "@testing-library/react";
import { SectionPreviewBlock } from "./landing-editor-section-preview";
import { mergeSectionProps } from "./landing-section-registry";
import { getBlockLayouts, layoutChangePatch } from "./block-catalog";

const links = [
  { label: "Agenda", anchor_id: "schedule", style: "text" },
  { label: "Venue", anchor_id: "venue", style: "text" },
];

describe("navigation layouts", () => {
  const layouts = getBlockLayouts("site_navigation").map((l) => l.id);

  it("offers the new styles in the layout picker", () => {
    expect(layouts).toEqual(
      expect.arrayContaining(["floating_capsule", "logo_left_links_right", "logo_centered", "stacked_centered", "plain_minimal"]),
    );
  });

  it("switching to Plain uses the light theme so text stays readable on the page", () => {
    expect(layoutChangePatch("site_navigation", "plain_minimal")).toMatchObject({ variant: "light" });
  });

  for (const layout of layouts) {
    for (const previewLayout of ["desktop", "mobile"] as const) {
      it(`${layout} renders on ${previewLayout}`, () => {
        render(
          <SectionPreviewBlock
            section={{ id: "nav", type: "site_navigation", props: mergeSectionProps("site_navigation", { layout, links, cta_label: "Get tickets", logo_text: "Summit", logo_url: "https://example.com/logo.svg" }) }}
            accentHex="#ea580c"
            previewLayout={previewLayout}
          />,
        );
        expect(screen.getByAltText("Summit")).toBeTruthy();
        if (previewLayout === "desktop") {
          expect(screen.getByText("Agenda")).toBeTruthy();
          expect(screen.getByText("Get tickets")).toBeTruthy();
        } else {
          expect(screen.getByLabelText("Open menu")).toBeTruthy();
        }
      });
    }
  }
});

describe("overlay hero", () => {
  const { navOverlapsHero } = jest.requireActual("./landing-site-nav");

  it("is on for the Over hero layout and for any layout with the switch on", () => {
    expect(navOverlapsHero({ layout: "transparent_over_hero" })).toBe(true);
    expect(navOverlapsHero({ layout: "floating_capsule", overlay_hero: true })).toBe(true);
    expect(navOverlapsHero({ layout: "logo_left_menu_right" })).toBe(false);
  });
});
