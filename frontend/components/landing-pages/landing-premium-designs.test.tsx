import { render } from "@testing-library/react";
import { SectionPreviewBlock } from "./landing-editor-section-preview";
import { mergeSectionProps } from "./landing-section-registry";
import { layoutChangePatch } from "./block-catalog";

const event = {
  name: "AWS re:Invent 2026",
  start_date: "2099-12-01",
  start_time: "09:00",
  venue_name: "Venetian Expo",
  city: "Las Vegas",
  country: "USA",
  cover_image: "https://example.com/cover.jpg",
};

const cases: [string, Record<string, unknown>][] = [
  ["hero", { layout: "aurora_spotlight" }],
  ["hero", { layout: "editorial_split" }],
  ["hero", { layout: "bento_showcase" }],
  ["details", { layout: "ribbon" }],
  ["details", { layout: "tickets" }],
  ["site_footer", { layout: "columns" }],
  ["site_footer", { layout: "centered" }],
  ["site_footer", { layout: "cta_band" }],
];

describe("premium designs render", () => {
  for (const [type, extra] of cases) {
    for (const layout of ["mobile", "tablet", "desktop"] as const) {
      for (const mode of ["editor", "public"]) {
        it(`${type} ${String(extra.layout)} ${layout} ${mode}`, () => {
          const patch = type === "details" ? {} : layoutChangePatch(type, String(extra.layout));
          const section = {
            id: "s1",
            type,
            anchor_id: type,
            props: { ...mergeSectionProps(type, {}), ...patch, ...extra },
          };
          const live = { event, formsById: {}, preferSavedCopy: mode === "editor" };
          const { container } = render(
            <SectionPreviewBlock section={section} previewLayout={layout} live={live as any} />,
          );
          expect(container.textContent?.length).toBeGreaterThan(0);
          if (type === "hero" && mode === "public") expect(container.textContent).toContain("Las Vegas");
        });
      }
    }
  }
});
