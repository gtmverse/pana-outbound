/** Design tokens — inline-style social cards (PNG-export safe). */

export const CARD_FONT =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export const CARD_RADIUS = 24;

export const COLORS = {
  ink: "#0f172a",
  inkMuted: "#475569",
  white: "#ffffff",
  green: "#22c55e",
  greenDark: "#16a34a",
} as const;

export function shadeHex(hex: string, amount: number): string {
  const h = hex.replace("#", "");
  if (h.length !== 6) return hex;
  const n = parseInt(h, 16);
  const r = Math.min(255, Math.max(0, ((n >> 16) & 255) + amount));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 255) + amount));
  const b = Math.min(255, Math.max(0, (n & 255) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

export function resolveAccent(accent?: string, fallback = COLORS.green): string {
  if (accent?.trim().startsWith("#") && accent.trim().length >= 4) return accent.trim();
  return fallback;
}
