import type { CSSProperties } from "react";

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/** Luminance where white and near-black have equal contrast. */
const FOREGROUND_LUMINANCE = 0.179;
const MIN_READABLE_CONTRAST = 3;

const SURFACE_PRESET_HEX: Record<string, string> = {
  white: "#ffffff",
  mist: "#fafafa",
  muted: "#f4f4f5",
};

/** WCAG relative luminance for #RRGGBB hex colors. */
export function hexRelativeLuminance(hex: string): number {
  const n = String(hex || "").replace("#", "");
  if (n.length !== 6) return 0;
  const channel = (i: number) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

export function contrastRatio(a: string, b: string): number {
  const l1 = hexRelativeLuminance(a);
  const l2 = hexRelativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** White or near-black, whichever stays readable on a solid fill. */
export function foregroundOnHex(background: string): string {
  const hex = String(background || "").trim();
  if (!isHexColor(hex)) return "#18181b";
  return hexRelativeLuminance(hex) > FOREGROUND_LUMINANCE ? "#18181b" : "#ffffff";
}

/**
 * Keep a chosen foreground when it already contrasts with the fill.
 * Otherwise switch to white or near-black.
 */
export function readableForeground(background: string, preferred?: string): string {
  const bg = String(background || "").trim();
  const pref = String(preferred || "").trim();
  if (isHexColor(pref) && isHexColor(bg) && contrastRatio(pref, bg) >= MIN_READABLE_CONTRAST) {
    return pref;
  }
  return foregroundOnHex(bg);
}

/** Solid fill plus a foreground that stays visible on it. */
export function contrastFill(background: string): { backgroundColor: string; color: string } {
  return { backgroundColor: background, color: foregroundOnHex(background) };
}

function hexChannels(hex: string): [number, number, number] | null {
  const n = String(hex || "").replace("#", "");
  if (!/^[0-9A-Fa-f]{6}$/.test(n)) return null;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
}

/** Paint a translucent overlay onto an opaque base. Alpha is 0–1. */
export function mixHex(base: string, overlay: string, alpha: number): string {
  const b = hexChannels(base);
  const o = hexChannels(overlay);
  if (!b || !o) return isHexColor(base) ? base : "#ffffff";
  const a = Math.min(1, Math.max(0, alpha));
  const channel = (i: number) => Math.round(b[i] * (1 - a) + o[i] * a);
  const byte = (n: number) => n.toString(16).padStart(2, "0");
  return `#${byte(channel(0))}${byte(channel(1))}${byte(channel(2))}`;
}

/**
 * Color for text that has no color control.
 * Omitted when the text's usual color already contrasts, so light backgrounds stay unchanged.
 */
export function contrastTextStyle(
  background: string,
  preferred: string,
): { color: string } | undefined {
  const next = readableForeground(background, preferred);
  if (next.toLowerCase() === preferred.toLowerCase()) return undefined;
  return { color: next };
}

/** Known section background, or null when it is transparent or theme-driven. */
export function resolveSectionBackgroundHex(
  p: Record<string, unknown>,
  fallback = "white",
): string | null {
  const custom = str(p.backgroundColor);
  if (custom === "transparent") return null;
  if (isHexColor(custom)) return custom;
  const key = str(p.background) || fallback;
  if (key === "transparent" || key === "accent") return null;
  return SURFACE_PRESET_HEX[key] || SURFACE_PRESET_HEX[fallback] || "#ffffff";
}

export function isHexColor(v: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(v);
}

/** `#RGB` or `#RRGGBB` as lowercase `#rrggbb`. Empty when it is not a hex color. */
export function canonicalHex(value: string): string {
  const s = String(value || "").trim();
  const short = /^#([0-9A-Fa-f]{3})$/.exec(s);
  if (short) {
    const [r, g, b] = short[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (isHexColor(s)) return s.toLowerCase();
  return "";
}

/**
 * A chosen button label color is painted as-is.
 * With no choice, pick a foreground that stays readable on the fill.
 */
export function buttonTextColor(chosen: string, background: string, fallback: string): string {
  const explicit = canonicalHex(chosen);
  if (explicit) return explicit;
  return readableForeground(background, fallback);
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
