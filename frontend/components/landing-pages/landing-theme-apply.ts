import { isHexColor, normalizeHex } from "./landing-section-surface";
import type { LandingSchema } from "./landing-section-registry";

const NEUTRAL_SATURATION = 0.08;
const ACCENT_MATCH_DISTANCE = 22;
const PAGE_BG_MATCH_DISTANCE = 14;

type Rgb = { r: number; g: number; b: number };
type Hsl = { h: number; s: number; l: number };

export type ThemeRetintOptions = {
  targetAccent: string;
  previousAccent?: string;
  previousPageBg?: string;
  nextPageBg?: string;
  /** Hero backgrounds follow the preset. Other blocks keep their surface colors. */
  sectionType?: string;
};

function hexToRgb(hex: string): Rgb | null {
  const n = hex.replace("#", "");
  if (!/^[0-9A-Fa-f]{6}$/.test(n)) return null;
  return {
    r: parseInt(n.slice(0, 2), 16),
    g: parseInt(n.slice(2, 4), 16),
    b: parseInt(n.slice(4, 6), 16),
  };
}

function rgbToHex({ r, g, b }: Rgb): string {
  const c = (x: number) =>
    Math.max(0, Math.min(255, Math.round(x)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function rgbDistance(a: Rgb, b: Rgb): number {
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

export function hexToHsl(hex: string): Hsl | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case r:
      h = (g - b) / d + (g < b ? 6 : 0);
      break;
    case g:
      h = (b - r) / d + 2;
      break;
    default:
      h = (r - g) / d + 4;
  }
  return { h: (h / 6) * 360, s, l };
}

function hue2rgb(p: number, q: number, t: number): number {
  let x = t;
  if (x < 0) x += 1;
  if (x > 1) x -= 1;
  if (x < 1 / 6) return p + (q - p) * 6 * x;
  if (x < 1 / 2) return q;
  if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
  return p;
}

export function hslToHex(h: number, s: number, l: number): string {
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const hue = (((h % 360) + 360) % 360) / 360;
  if (sat === 0) {
    const v = Math.round(lig * 255);
    return rgbToHex({ r: v, g: v, b: v });
  }
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  return rgbToHex({
    r: hue2rgb(p, q, hue + 1 / 3) * 255,
    g: hue2rgb(p, q, hue) * 255,
    b: hue2rgb(p, q, hue - 1 / 3) * 255,
  });
}

function closeTo(color: string, target: string | undefined, maxDist: number): boolean {
  if (!target || !isHexColor(target)) return false;
  const a = hexToRgb(color);
  const b = hexToRgb(target);
  if (!a || !b) return false;
  return rgbDistance(a, b) <= maxDist;
}

/** Remap a chromatic hex onto the target accent, keeping lightness. Neutrals stay put. */
export function retintHexToAccent(color: string, options: ThemeRetintOptions): string {
  const raw = String(color || "").trim();
  if (!isHexColor(raw)) return color;
  const hex = raw.toLowerCase();
  const accent = normalizeHex(options.targetAccent, "");
  if (!isHexColor(accent)) return color;

  if (closeTo(hex, options.previousAccent, ACCENT_MATCH_DISTANCE)) {
    return accent.toLowerCase();
  }
  if (options.nextPageBg && closeTo(hex, options.previousPageBg, PAGE_BG_MATCH_DISTANCE)) {
    return normalizeHex(options.nextPageBg, hex).toLowerCase();
  }

  const src = hexToHsl(hex);
  const dst = hexToHsl(accent);
  if (!src || !dst) return color;
  if (src.s < NEUTRAL_SATURATION) return color;

  return hslToHex(dst.h, src.s, src.l).toLowerCase();
}

/**
 * User-controlled surface colors. Hero backgrounds are theme-controlled and
 * are removed from this set when the section is a hero.
 */
const LOCKED_SURFACE_COLOR_KEYS = new Set([
  "backgroundColor",
  "solidColor",
  "panelTint",
  "gradientFrom",
  "gradientVia",
  "gradientTo",
  "overlayColor",
  "bandColor",
  "titleColor",
  "bodyColor",
  "captionColor",
  "text_color",
  "buttonBg",
  "secondaryButtonBg",
]);

const HERO_PRESET_BACKGROUND_KEYS = new Set([
  "solidColor",
  "gradientFrom",
  "gradientVia",
  "gradientTo",
  "overlayColor",
]);

/**
 * Button fills on the hero and navigation follow the accent.
 * CTA banner fills stay put. CTA banner button text follows the accent.
 */
const PRIMARY_BUTTON_BG_KEYS = new Set([
  "primaryCtaColor",
  "cta_color",
  "buttonColor",
  "secondaryButtonColor",
]);

function syncPrimaryButtonBackgrounds<T>(value: T, accent: string): T {
  if (Array.isArray(value)) {
    return value.map((item) => syncPrimaryButtonBackgrounds(item, accent)) as T;
  }
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const raw = typeof nested === "string" ? nested.trim() : "";
      next[key] =
        PRIMARY_BUTTON_BG_KEYS.has(key) && isHexColor(raw)
          ? accent.toLowerCase()
          : syncPrimaryButtonBackgrounds(nested, accent);
    }
    return next as T;
  }
  return value;
}

function isLockedSurfaceKey(key: string, sectionType: string | undefined): boolean {
  if (!LOCKED_SURFACE_COLOR_KEYS.has(key)) return false;
  return !(sectionType === "hero" && HERO_PRESET_BACKGROUND_KEYS.has(key));
}

export function retintColorTree<T>(value: T, options: ThemeRetintOptions): T {
  if (typeof value === "string") {
    return (isHexColor(value.trim()) ? retintHexToAccent(value.trim(), options) : value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => retintColorTree(item, options)) as T;
  }
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      next[key] = isLockedSurfaceKey(key, options.sectionType)
        ? nested
        : retintColorTree(nested, options);
    }
    return next as T;
  }
  return value;
}

const DEFAULT_THEME = {
  accent_hex: "#4f46e5",
  page_bg: "#f4f4f5",
  heading_font: "",
  body_font: "",
};

export type ApplyThemeOptions = {
  /** Presets restyle hero backgrounds and accent washes. Primary buttons follow either way. */
  retintSections?: boolean;
};

/** Apply theme tokens. Presets restyle the page. Any accent edit snaps primary buttons. */
export function applyThemeToSchema(
  schema: LandingSchema,
  patch: Record<string, unknown>,
  options?: ApplyThemeOptions,
): LandingSchema {
  const prevTheme = { ...DEFAULT_THEME, ...(schema.theme || {}) };
  const nextTheme = { ...prevTheme, ...patch };
  const previousAccent = normalizeHex(prevTheme.accent_hex, DEFAULT_THEME.accent_hex);
  const targetAccent = normalizeHex(nextTheme.accent_hex, DEFAULT_THEME.accent_hex);
  const previousPageBg = normalizeHex(prevTheme.page_bg, DEFAULT_THEME.page_bg);
  const nextPageBg = normalizeHex(nextTheme.page_bg, DEFAULT_THEME.page_bg);
  // Presets restyle hero backgrounds and other accent washes.
  // Any accent edit also snaps stored primary-button fills to that accent.
  const accentInPatch = isHexColor(String(patch.accent_hex || "").trim());
  const shouldRetint = options?.retintSections === true && accentInPatch;

  const sections = (schema.sections || []).map((section) => {
    let props = section.props || {};
    if (shouldRetint) {
      props = retintColorTree(props, {
        targetAccent,
        previousAccent,
        previousPageBg,
        nextPageBg,
        sectionType: section.type,
      });
    }
    if (accentInPatch) props = syncPrimaryButtonBackgrounds(props, targetAccent);
    return { ...section, props };
  });

  return { ...schema, theme: nextTheme, sections };
}
