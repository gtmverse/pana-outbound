import type { CSSProperties } from "react";

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

export function isHexColor(v: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(v);
}

/** Preset tailwind bg + optional custom hex override on sections. */
export function resolveSectionSurface(
  p: Record<string, unknown>,
  presets: Record<string, string>,
  fallback = "white",
): { className: string; style?: CSSProperties } {
  const custom = str(p.backgroundColor);
  if (custom === "transparent") {
    return { className: "bg-transparent" };
  }
  if (isHexColor(custom)) {
    return { className: "", style: { backgroundColor: custom } };
  }
  const key = str(p.background) || fallback;
  if (key === "transparent") {
    return { className: "bg-transparent" };
  }
  return { className: presets[key] || presets[fallback] || "" };
}

export function normalizeHex(v: unknown, fallback: string): string {
  const s = str(v);
  return isHexColor(s) ? s : fallback;
}

/**
 * Color the user picked for a designed block.
 * The original template wash stays when neither field has been changed.
 * Template pages store `#ffffff` as an unused background, so that value is not a choice.
 */
export function chosenBlockFill(p: Record<string, unknown>, designedDefault: string): string {
  const designed = designedDefault.toLowerCase();
  const solid = str(p.solidColor);
  if (isHexColor(solid) && solid.toLowerCase() !== designed) return solid;
  const custom = str(p.backgroundColor);
  if (isHexColor(custom) && custom.toLowerCase() !== "#ffffff" && custom.toLowerCase() !== designed) {
    return custom;
  }
  return "";
}
