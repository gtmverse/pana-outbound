/**
 * Maps workspace branding hex (#RRGGBB) to shadcn/Tailwind HSL tokens (space-separated, no hsl()).
 */

const HEX = /^#?([0-9a-f]{6})$/i;

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance 0–1 (sRGB). */
export function relativeLuminanceFromHex(hex: string): number | null {
  const m = HEX.exec(String(hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = srgbToLinear(((n >> 16) & 0xff) / 255);
  const g = srgbToLinear(((n >> 8) & 0xff) / 255);
  const b = srgbToLinear((n & 0xff) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Foreground HSL triplet for text on a solid `hex` background (readable contrast). */
export function primaryForegroundHslForHex(hex: string): string {
  const L = relativeLuminanceFromHex(hex);
  if (L == null) return "210 40% 98%";
  return L > 0.45 ? "222.2 47.4% 11.2%" : "210 40% 98%";
}

export function hexToHslSpaceSeparated(hex: string): string | null {
  const m = HEX.exec(String(hex).trim());
  if (!m) return null;
  const num = parseInt(m[1], 16);
  const r = ((num >> 16) & 0xff) / 255;
  const g = ((num >> 8) & 0xff) / 255;
  const b = (num & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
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
    h /= 6;
  }
  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

/** Olai individual-plan accent. Team workspaces keep their own branding color. */
export const INDIVIDUAL_PLAN_PRIMARY_HEX = "#E56339";

/** Default accent when a team workspace has not chosen one. */
export const TEAM_PLAN_PRIMARY_HEX = "#f97316";

const THEME_KEYS = [
  "--primary",
  "--primary-foreground",
  "--ring",
  "--sidebar-primary",
  "--sidebar-primary-foreground",
  "--sidebar-ring",
] as const;

/**
 * Apply workspace accent to document theme tokens so `bg-primary`, `text-primary`, etc. follow branding.
 * Clears overrides when `accentHex` is empty or invalid.
 */
export function applyWorkspaceAccentToDocument(accentHex: string | null | undefined): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const raw = accentHex && String(accentHex).trim();
  const hsl = raw ? hexToHslSpaceSeparated(raw) : null;
  if (!hsl) {
    for (const k of THEME_KEYS) {
      root.style.removeProperty(k);
    }
    return;
  }
  const fg = primaryForegroundHslForHex(raw!);
  root.style.setProperty("--primary", hsl);
  root.style.setProperty("--primary-foreground", fg);
  root.style.setProperty("--ring", hsl);
  root.style.setProperty("--sidebar-primary", hsl);
  root.style.setProperty("--sidebar-primary-foreground", fg);
  root.style.setProperty("--sidebar-ring", hsl);
}
