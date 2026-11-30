import { applyThemeToSchema, hexToHsl, retintHexToAccent } from "./landing-theme-apply";
import type { LandingSchema } from "./landing-section-registry";

function hueOf(hex: string): number {
  return hexToHsl(hex)?.h ?? 0;
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

describe("retintHexToAccent", () => {
  const indigo = "#4f46e5";

  it("turns a light peach wash into a light indigo wash", () => {
    const next = retintHexToAccent("#FFF5F2", { targetAccent: indigo });
    const src = hexToHsl("#FFF5F2")!;
    const out = hexToHsl(next)!;
    expect(out.l).toBeGreaterThan(0.9);
    expect(Math.abs(out.l - src.l)).toBeLessThan(0.03);
    expect(hueDistance(out.h, hueOf(indigo))).toBeLessThan(8);
  });

  it("turns a dark green overlay into a dark indigo overlay", () => {
    const next = retintHexToAccent("#0D2818", { targetAccent: indigo });
    const src = hexToHsl("#0D2818")!;
    const out = hexToHsl(next)!;
    expect(out.l).toBeLessThan(0.2);
    expect(Math.abs(out.l - src.l)).toBeLessThan(0.03);
    expect(hueDistance(out.h, hueOf(indigo))).toBeLessThan(8);
  });

  it("leaves white, black, and gray unchanged", () => {
    const opts = { targetAccent: indigo };
    expect(retintHexToAccent("#ffffff", opts).toLowerCase()).toBe("#ffffff");
    expect(retintHexToAccent("#000000", opts).toLowerCase()).toBe("#000000");
    expect(retintHexToAccent("#f4f4f5", opts).toLowerCase()).toBe("#f4f4f5");
  });

  it("maps the previous accent onto the new accent exactly", () => {
    expect(
      retintHexToAccent("#15803d", {
        targetAccent: indigo,
        previousAccent: "#15803d",
      }),
    ).toBe(indigo);
  });
});

describe("applyThemeToSchema", () => {
  function schema(overrides?: Partial<LandingSchema>): LandingSchema {
    return {
      version: 1,
      branding: {},
      theme: { accent_hex: "#15803d", page_bg: "#f0fdf4" },
      sections: [
        {
          id: "hero",
          type: "hero",
          props: {
            layout: "community_meetup",
            solidColor: "#FFF5F2",
            gradientFrom: "#0f172a",
            titleColor: "#1c1917",
            bodyColor: "#44403c",
            primaryCtaColor: "#3ff180",
          },
        },
        {
          id: "cta",
          type: "cta_banner",
          props: {
            layout: "full_width_band",
            panelTint: "#FFF5F2",
            buttonBg: "#3ff180",
            buttonColor: "#111111",
            secondaryButtonBg: "#ffffff",
            secondaryButtonColor: "#0f172a",
          },
        },
        {
          id: "nav",
          type: "site_navigation",
          props: { backgroundColor: "#0A60F5", text_color: "#f8fafc", cta_color: "#ea580c" },
        },
      ],
      ...overrides,
    };
  }

  it("retints accent colors and leaves surface colors when a preset is applied", () => {
    const next = applyThemeToSchema(
      schema(),
      {
        accent_hex: "#4f46e5",
        page_bg: "#f4f4f5",
      },
      { retintSections: true },
    );
    const hero = next.sections[0].props;
    const panel = next.sections[1].props;
    const nav = next.sections[2].props;
    const heroBg = String(hero.solidColor);
    expect(heroBg.toLowerCase()).not.toBe("#fff5f2");
    expect(hexToHsl(heroBg)!.l).toBeGreaterThan(0.9);
    expect(hueDistance(hueOf(heroBg), hueOf("#4f46e5"))).toBeLessThan(8);
    expect(hueDistance(hueOf(String(hero.gradientFrom)), hueOf("#4f46e5"))).toBeLessThan(8);
    expect(hero.titleColor).toBe("#1c1917");
    expect(hero.bodyColor).toBe("#44403c");
    expect(String(hero.primaryCtaColor).toLowerCase()).toBe("#4f46e5");
    expect(panel.panelTint).toBe("#FFF5F2");
    expect(panel.buttonBg).toBe("#3ff180");
    expect(String(panel.buttonColor).toLowerCase()).toBe("#4f46e5");
    expect(panel.secondaryButtonBg).toBe("#ffffff");
    expect(String(panel.secondaryButtonColor).toLowerCase()).toBe("#4f46e5");
    expect(nav.backgroundColor).toBe("#0A60F5");
    expect(nav.text_color).toBe("#f8fafc");
    expect(String(nav.cta_color).toLowerCase()).toBe("#4f46e5");
    expect(next.theme?.accent_hex).toBe("#4f46e5");
    expect(next.theme?.page_bg).toBe("#f4f4f5");
  });

  it("does not retint section colors when only the page background changes", () => {
    const next = applyThemeToSchema(schema(), { page_bg: "#fff7ed" });
    expect(next.sections[0].props.solidColor).toBe("#FFF5F2");
    expect(next.sections[0].props.primaryCtaColor).toBe("#3ff180");
    expect(next.theme?.page_bg).toBe("#fff7ed");
    expect(next.theme?.accent_hex).toBe("#15803d");
  });

  it("leaves section colors alone when only the accent token changes", () => {
    const next = applyThemeToSchema(schema(), { accent_hex: "#4f46e5" });
    expect(next.sections[0].props.solidColor).toBe("#FFF5F2");
    expect(next.sections[0].props.titleColor).toBe("#1c1917");
    expect(next.sections[0].props.bodyColor).toBe("#44403c");
    expect(String(next.sections[0].props.primaryCtaColor).toLowerCase()).toBe("#4f46e5");
    expect(next.sections[1].props.panelTint).toBe("#FFF5F2");
    expect(next.sections[1].props.buttonBg).toBe("#3ff180");
    expect(String(next.sections[1].props.buttonColor).toLowerCase()).toBe("#4f46e5");
    expect(String(next.sections[1].props.secondaryButtonColor).toLowerCase()).toBe("#4f46e5");
    expect(next.sections[2].props.backgroundColor).toBe("#0A60F5");
    expect(String(next.sections[2].props.cta_color).toLowerCase()).toBe("#4f46e5");
    expect(next.theme?.accent_hex).toBe("#4f46e5");
    expect(next.theme?.page_bg).toBe("#f0fdf4");
  });

  it("snaps a custom primary button to the accent from the Accent picker", () => {
    const next = applyThemeToSchema(schema(), { accent_hex: "#e11d48" });
    expect(String(next.sections[0].props.primaryCtaColor).toLowerCase()).toBe("#e11d48");
    expect(next.sections[1].props.buttonBg).toBe("#3ff180");
    expect(String(next.sections[2].props.cta_color).toLowerCase()).toBe("#e11d48");
    expect(next.sections[0].props.solidColor).toBe("#FFF5F2");
    expect(next.sections[0].props.titleColor).toBe("#1c1917");
    expect(next.sections[0].props.bodyColor).toBe("#44403c");
    expect(next.sections[1].props.panelTint).toBe("#FFF5F2");
    expect(next.sections[1].props.buttonBg).toBe("#3ff180");
    expect(String(next.sections[1].props.buttonColor).toLowerCase()).toBe("#e11d48");
    expect(next.sections[2].props.backgroundColor).toBe("#0A60F5");
  });

  it("keeps surface colors when the same preset is applied again", () => {
    const next = applyThemeToSchema(
      schema(),
      {
        accent_hex: "#15803d",
        page_bg: "#f0fdf4",
      },
      { retintSections: true },
    );
    const heroBg = String(next.sections[0].props.solidColor);
    expect(heroBg.toLowerCase()).not.toBe("#fff5f2");
    expect(hueDistance(hueOf(heroBg), hueOf("#15803d"))).toBeLessThan(8);
    expect(next.sections[0].props.titleColor).toBe("#1c1917");
    expect(next.sections[0].props.bodyColor).toBe("#44403c");
    expect(next.sections[1].props.panelTint).toBe("#FFF5F2");
    expect(next.sections[1].props.buttonBg).toBe("#3ff180");
    expect(String(next.sections[1].props.buttonColor).toLowerCase()).toBe("#15803d");
    expect(next.sections[2].props.backgroundColor).toBe("#0A60F5");
    expect(String(next.sections[0].props.primaryCtaColor).toLowerCase()).toBe("#15803d");
  });
});
