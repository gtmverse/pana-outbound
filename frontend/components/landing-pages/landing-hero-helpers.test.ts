import { buttonTextColor, contrastRatio, foregroundOnHex, readableForeground } from "./landing-hero-helpers";
import { contrastTextStyle, mixHex, resolveSectionSurface } from "./landing-section-surface";

describe("foregroundOnHex", () => {
  it("uses dark text on white and bright fills", () => {
    expect(foregroundOnHex("#ffffff")).toBe("#18181b");
    expect(foregroundOnHex("#3ff180")).toBe("#18181b");
  });

  it("uses white text on a dark accent", () => {
    expect(foregroundOnHex("#4f46e5")).toBe("#ffffff");
    expect(foregroundOnHex("#0a1220")).toBe("#ffffff");
  });
});

describe("resolveSectionSurface", () => {
  it("paints a custom background without recoloring heading or body text", () => {
    const dark = resolveSectionSurface({ backgroundColor: "#0a1220" }, { white: "bg-white" });
    expect(dark.style?.backgroundColor).toBe("#0a1220");
    expect(dark.style?.color).toBeUndefined();
  });
});

describe("contrastTextStyle", () => {
  it("keeps the usual color on a light wash and flips it on a dark section", () => {
    const lightWash = mixHex("#ffffff", "#4f46e5", 20 / 255);
    const darkWash = mixHex("#0a1220", "#4f46e5", 20 / 255);
    expect(contrastTextStyle(lightWash, "#18181b")).toBeUndefined();
    expect(contrastTextStyle(lightWash, "#52525b")).toBeUndefined();
    expect(contrastTextStyle(darkWash, "#18181b")).toEqual({ color: "#ffffff" });
    expect(contrastTextStyle(darkWash, "#52525b")).toEqual({ color: "#ffffff" });
  });
});

describe("readableForeground", () => {
  it("keeps a theme color that already contrasts", () => {
    expect(readableForeground("#ffffff", "#e11d48")).toBe("#e11d48");
    expect(contrastRatio("#e11d48", "#ffffff")).toBeGreaterThan(3);
  });

  it("replaces a theme color that disappears into the fill", () => {
    expect(readableForeground("#ffffff", "#3ff180")).toBe("#18181b");
    expect(readableForeground("#ffffff", "#ffffff")).toBe("#18181b");
  });
});

describe("buttonTextColor", () => {
  it("paints the chosen label color, including a short hex", () => {
    expect(buttonTextColor("#FFF", "#ffffff", "#4f46e5")).toBe("#ffffff");
    expect(buttonTextColor("#111111", "#ffffff", "#4f46e5")).toBe("#111111");
  });

  it("falls back to a readable color when the field is empty", () => {
    expect(buttonTextColor("", "#ffffff", "#4f46e5")).toBe("#4f46e5");
    expect(buttonTextColor("", "#ffffff", "#ffffff")).toBe("#18181b");
  });
});
