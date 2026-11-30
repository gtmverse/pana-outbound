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
          props: { layout: "community_meetup", solidColor: "#FFF5F2" },
        },
        {
          id: "rsvp",
          type: "book_demo",
          props: { layout: "rsvp_panel", panelTint: "#FFF5F2", cta_color: "#15803d" },
        },
      ],
      ...overrides,
    };
  }

  it("retints hero and panel backgrounds when the accent changes", () => {
    const next = applyThemeToSchema(schema(), {
      accent_hex: "#4f46e5",
      page_bg: "#f4f4f5",
    });
    const heroBg = String(next.sections[0].props.solidColor);
    const panel = String(next.sections[1].props.panelTint);
    const cta = String(next.sections[1].props.cta_color);
    expect(heroBg.toLowerCase()).not.toBe("#fff5f2");
    expect(panel.toLowerCase()).not.toBe("#fff5f2");
    expect(hexToHsl(heroBg)!.l).toBeGreaterThan(0.9);
    expect(hueDistance(hueOf(heroBg), hueOf("#4f46e5"))).toBeLessThan(8);
    expect(cta.toLowerCase()).toBe("#4f46e5");
    expect(next.theme?.accent_hex).toBe("#4f46e5");
    expect(next.theme?.page_bg).toBe("#f4f4f5");
  });

  it("does not retint section colors when only the page background changes", () => {
    const next = applyThemeToSchema(schema(), { page_bg: "#fff7ed" });
    expect(next.sections[0].props.solidColor).toBe("#FFF5F2");
    expect(next.theme?.page_bg).toBe("#fff7ed");
    expect(next.theme?.accent_hex).toBe("#15803d");
  });

  it("retints leftover template washes when the same preset is applied again", () => {
    const next = applyThemeToSchema(schema(), {
      accent_hex: "#15803d",
      page_bg: "#f0fdf4",
    });
    const heroBg = String(next.sections[0].props.solidColor);
    expect(heroBg.toLowerCase()).not.toBe("#fff5f2");
    expect(hueDistance(hueOf(heroBg), hueOf("#15803d"))).toBeLessThan(8);
  });
});
