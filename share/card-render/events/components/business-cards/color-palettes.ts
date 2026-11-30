// Vendored from frontend/components/business-cards/color-palettes.ts by scripts/sync-card-render.sh — do not edit here.
import { signatureLogoOnDark } from "@/card-render/events/lib/signatureGallerySample";
import { relativeLuminanceFromHex } from "@/card-render/events/lib/workspaceTheme";

export interface ColorPalette {
  id: string;
  name: string;
  background: string;
  primary: string;
  secondary: string;
  tertiary: string;
}

export const COLOR_PALETTES: ColorPalette[] = [
  {
    id: "dark-professional",
    name: "Dark Professional",
    background: "#FFFFFF",
    primary: "#000000",
    secondary: "#1F2937",
    tertiary: "#FF5400",
  },
  {
    id: "blue-green",
    name: "Blue Green",
    background: "#FFFFFF",
    primary: "#1E3A8A",
    secondary: "#000000",
    tertiary: "#10B981",
  },
  {
    id: "pink-red",
    name: "Pink Red",
    background: "#FFFFFF",
    primary: "#EC4899",
    secondary: "#991B1B",
    tertiary: "#FFFFFF",
  },
  {
    id: "orange-brown",
    name: "Orange Brown",
    background: "#FFFFFF",
    primary: "#FF5400",
    secondary: "#78350F",
    tertiary: "#E9D5FF",
  },
  {
    id: "modern-blue",
    name: "Modern Blue",
    background: "#2563EB",
    primary: "#FFFFFF",
    secondary: "#60A5FA",
    tertiary: "#FF5400",
  },
  {
    id: "elegant-purple",
    name: "Elegant Purple",
    background: "#FFFFFF",
    primary: "#9333EA",
    secondary: "#6B21A8",
    tertiary: "#F3F4F6",
  },
  {
    id: "minimal-gray",
    name: "Minimal Gray",
    background: "#F9FAFB",
    primary: "#111827",
    secondary: "#6B7280",
    tertiary: "#D1D5DB",
  },
  {
    id: "vibrant-orange",
    name: "Vibrant Orange",
    background: "#FFFFFF",
    primary: "#FF5400",
    secondary: "#EA580C",
    tertiary: "#FED7AA",
  },
];

export interface CardColors {
  background: string;
  primary: string;
  secondary: string;
  tertiary: string;
  waveStart?: string;
  waveEnd?: string;
  mosaicTop?: string;
  mosaicTopEnd?: string;
  mosaicBottom?: string;
  mosaicBottomEnd?: string;
}

/** Label color that stays readable on a theme or background fill. */
export function inkOn(hex?: string) {
  const h = (hex || "").replace("#", "");
  if (h.length !== 6) return "#17120f";
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return "#17120f";
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? "#17120f" : "#ffffff";
}

export function hasCustomShell(
  colors: { background?: string; waveStart?: string; waveEnd?: string } | null | undefined,
  designed: string,
) {
  const start = (colors?.waveStart || "").trim();
  const end = (colors?.waveEnd || "").trim();
  if (start && end && start.toLowerCase() !== end.toLowerCase()) return true;
  const bg = (colors?.background || "").trim();
  return Boolean(bg) && bg.toLowerCase() !== designed.toLowerCase();
}

type ShellColors = { background?: string; waveStart?: string; waveEnd?: string } | null | undefined;

/**
 * The default Pana wordmark is black; on a dark banner swap it for the white one.
 * Uploaded logos are left alone. `bannerBase` is the banner's main colour.
 */
export function logoForBanner(logoUrl: string, bannerBase: string) {
  const luminance = relativeLuminanceFromHex(bannerBase || "");
  return luminance != null && luminance < 0.45 ? signatureLogoOnDark(logoUrl) : logoUrl;
}

/** Main colour of a "banner" background: the custom shell colour, else the palette primary. */
export function bannerBaseColor(colors: ShellColors & { primary?: string }, designed: string) {
  return paintBackground(colors, designed, "banner") ? shellFlat(colors, designed) : colors?.primary || "";
}

function hexChannels(value: string) {
  const h = value.replace("#", "");
  const n = parseInt(h.length === 6 ? h : "000000", 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function mixHex(from: string, to: string, amount: number) {
  const A = hexChannels(from);
  const B = hexChannels(to);
  const channel = (start: number, end: number) =>
    Math.max(0, Math.min(255, Math.round(start + (end - start) * amount)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(A.r, B.r)}${channel(A.g, B.g)}${channel(A.b, B.b)}`;
}

function backgroundStops(colors: ShellColors, designed: string) {
  const start = (colors?.waveStart || "").trim();
  const end = (colors?.waveEnd || "").trim();
  const gradient = Boolean(start && end && start.toLowerCase() !== end.toLowerCase());
  const solid = (colors?.background || "").trim() || designed;
  return { gradient, solid, a: gradient ? start : solid, b: gradient ? end : solid };
}

/**
 * Recolor a template in its own background shape.
 * Empty string means the designed artwork should stay.
 */
export function paintBackground(
  colors: ShellColors,
  designed: string,
  style: "flat" | "banner" | "soft-fade" | "radial" | "metal" | "diagonal" | "vertical" | "trio",
) {
  const { gradient, solid, a, b } = backgroundStops(colors, designed);
  const custom = gradient || solid.toLowerCase() !== designed.toLowerCase();
  if (!custom) return "";
  if (style === "flat") {
    return gradient ? `linear-gradient(180deg, ${a} 0%, ${b} 100%)` : solid;
  }
  if (style === "banner") {
    return `linear-gradient(120deg, ${a} 0%, ${gradient ? b : mixHex(solid, "#000000", 0.28)} 100%)`;
  }
  if (style === "soft-fade") {
    const mid = gradient ? mixHex(a, b, 0.45) : mixHex(solid, "#ffffff", 0.35);
    const tail = gradient ? b : mixHex(solid, "#ffffff", 0.72);
    return `linear-gradient(180deg, ${a} 0%, ${mid} 28%, ${tail} 46%, ${tail} 100%)`;
  }
  if (style === "radial") {
    const blob = gradient ? a : mixHex(solid, "#ffffff", 0.4);
    const base = gradient ? b : solid;
    return `radial-gradient(circle at 80% 0%, ${blob} 0%, transparent 40%), ${base}`;
  }
  if (style === "metal") {
    const from = gradient ? a : mixHex(solid, "#000000", 0.28);
    const to = gradient ? b : mixHex(solid, "#ffffff", 0.35);
    const mid = mixHex(from, to, 0.5);
    const shine = mixHex(to, "#ffffff", 0.25);
    return `linear-gradient(0deg, ${from} 0%, ${shine} 27.9%, ${mid} 54.8%, ${to} 84.6%)`;
  }
  if (style === "diagonal") {
    return `linear-gradient(135deg, ${a} 0%, ${gradient ? b : mixHex(solid, "#000000", 0.22)} 100%)`;
  }
  if (style === "vertical") {
    return `linear-gradient(180deg, ${a} 0%, ${gradient ? b : mixHex(solid, "#000000", 0.22)} 100%)`;
  }
  return `linear-gradient(180deg, ${gradient ? a : mixHex(solid, "#ffffff", 0.62)} 0%, ${mixHex(a, b, gradient ? 0.5 : 0.28)} 48%, ${gradient ? b : mixHex(solid, "#ffffff", 0.48)} 100%)`;
}

/** Flat color for masks. A gradient uses its lower stop. */
export function shellFlat(colors: ShellColors, designed: string) {
  const { gradient, solid, b } = backgroundStops(colors, designed);
  return gradient ? b : solid;
}

/** Solid background, or a top-to-bottom gradient on flat cards. */
export function shellBackground(colors: ShellColors, designed: string) {
  return paintBackground(colors, designed, "flat") || (colors?.background || "").trim() || designed;
}

export function fieldCaption(
  form: { social_links?: Array<{ type?: string; url?: string; label?: string }> } | null | undefined,
  key: string,
  fallback: string,
) {
  const row = (form?.social_links || []).find(
    (item) =>
      String(item.type || "").toLowerCase() === "caption" &&
      String(item.url || "") === key,
  );
  if (row?.label !== undefined && row.label !== null) {
    if (fallback === "") return row.label;
    return row.label.trim() ? row.label : fallback;
  }
  return fallback;
}

export function buttonLabel(
  form: {
    lead_capture?: { cta_label?: string };
    lead_capture_config?: { cta_label?: string };
  } | null | undefined,
  fallback: string,
) {
  return (
    (form?.lead_capture?.cta_label || form?.lead_capture_config?.cta_label || "").trim() ||
    fallback
  );
}

export const DEFAULT_COLORS: CardColors = {
  background: "#FFFFFF",
  primary: "#000000",
  secondary: "#1F2937",
  tertiary: "#FF5400",
};

/** Default colors per template. Two dark (primary, secondary) + one light (tertiary). */
export const TEMPLATE_DEFAULT_COLORS: Record<string, CardColors> = {
  "template-13": {
    background: "#FFFFFF",
    primary: "#1e3a8a",
    secondary: "#0f172a",
    tertiary: "#dbeafe",
  },
  "template-14": {
    background: "#FFFFFF",
    primary: "#134e4a",
    secondary: "#0d3d38",
    tertiary: "#ccfbf1",
  },
  "template-15": {
    background: "#FFFFFF",
    primary: "#312e81",
    secondary: "#1e1b4b",
    tertiary: "#e0e7ff",
  },
  "template-16": {
    background: "#FEF3C7",
    primary: "#B45309",
    secondary: "#78350f",
    tertiary: "#FEF9C3",
  },
  "template-17": {
    background: "#0f172a",
    primary: "#0f172a",
    secondary: "#1e293b",
    tertiary: "#f8fafc",
  },
  "template-18": {
    background: "#0f0f0f",
    primary: "#0f0f0f",
    secondary: "#1f1f1f",
    tertiary: "#FBBF24",
  },
  "template-21": {
    background: "#FFFFFF",
    primary: "#111827",
    secondary: "#111827",
    tertiary: "#f3f4f6",
  },
  "template-22": {
    background: "#0f172a",
    primary: "#0f172a",
    secondary: "#0f172a",
    tertiary: "#ffffff",
  },
  "template-23": {
    background: "#f4eee6",
    primary: "#8b5e3c",
    secondary: "#2c2118",
    tertiary: "#ffffff",
  },
  "template-24": {
    background: "#12261d",
    primary: "#12261d",
    secondary: "#12261d",
    tertiary: "#d7f5e3",
  },
  "template-25": {
    background: "#111111",
    primary: "#111111",
    secondary: "#111111",
    tertiary: "#D4F34A",
  },
  "template-26": {
    background: "#FFFFFF",
    primary: "#750cff",
    secondary: "#5b00cc",
    tertiary: "#eddfff",
    waveStart: "#B5A8FE",
    waveEnd: "#FFBEE7",
  },
  "template-27": { background: "#110a06", primary: "#fac607", secondary: "#5c5c5c", tertiary: "#eee" },
  "template-28": { background: "#f6f1e8", primary: "#fac607", secondary: "#201b16", tertiary: "#fffdf8" },
  "template-29": { background: "#2a2a2a", primary: "#fac607", secondary: "#5a5a5a", tertiary: "#ffffff" },
  "template-30": { background: "#ffffff", primary: "#7b5cff", secondary: "#ff8a3d", tertiary: "#fff7ef" },
  "template-31": { background: "#fffdf8", primary: "#f5c518", secondary: "#1c1c1c", tertiary: "#ffffff" },
  "template-32": { background: "#1b1c22", primary: "#2ec4b6", secondary: "#1f8f78", tertiary: "#ffffff" },
  "template-33": { background: "#fff7f8", primary: "#ff4d8d", secondary: "#ff8a3d", tertiary: "#ffffff" },
  "template-34": { background: "#f4f1ec", primary: "#111111", secondary: "#666666", tertiary: "#ffffff" },
  "template-35": { background: "#071426", primary: "#2563eb", secondary: "#2ee6d6", tertiary: "#ffffff" },
  "template-36": { background: "#f6efe8", primary: "#c47a62", secondary: "#2a2422", tertiary: "#ffffff" },
  "template-37": { background: "#f8fafc", primary: "#2563eb", secondary: "#0f172a", tertiary: "#ffffff" },
  "template-38": { background: "#111111", primary: "#fac607", secondary: "#5c5c5c", tertiary: "#ffffff" },
  "template-39": { background: "#f4f0ff", primary: "#8460ff", secondary: "#19006f", tertiary: "#ffffff" },
  "template-40": { background: "#f6f1e8", primary: "#111111", secondary: "#6d645b", tertiary: "#fbfaf8" },
  "template-41": { background: "#f4f7ff", primary: "#14b8a6", secondary: "#6366f1", tertiary: "#ffffff" },
  "template-42": { background: "#f5f5f5", primary: "#fac607", secondary: "#171717", tertiary: "#ffffff" },
  "template-43": { background: "#ffffff", primary: "#1e40af", secondary: "#06b6d4", tertiary: "#ecfeff" },
  "template-44": { background: "#ffffff", primary: "#dc2626", secondary: "#1e293b", tertiary: "#fef2f2" },
  "template-45": { background: "#0f172a", primary: "#a3e635", secondary: "#1e293b", tertiary: "#f8fafc" },
  "template-46": { background: "#101112", primary: "#E9E7E1", secondary: "#AAA9A4", tertiary: "#191A1C" },
  "template-47": { background: "#ffffff", primary: "#1643B8", secondary: "#6D8AB5", tertiary: "#F4F7FB" },
  "template-48": { background: "#FFFDF5", primary: "#EE694B", secondary: "#355ED0", tertiary: "#F5D859" },
  "template-49": { background: "#F7F4EB", primary: "#F4C454", secondary: "#163F49", tertiary: "#163F49" },
  "template-50": { background: "#F3EFF5", primary: "#30213F", secondary: "#716779", tertiary: "#D5ED91" },
  "template-51": { background: "#FFFEEE", primary: "#DDE688", secondary: "#757F3D", tertiary: "#E5EB9F" },
  "template-52": { background: "#FFF9F8", primary: "#292529", secondary: "#A96D83", tertiary: "#F6E3E6" },
  "template-53": { background: "#FAF7F0", primary: "#4F241F", secondary: "#81746B", tertiary: "#FAF7F0" },
  "template-54": { background: "#111826", primary: "#A184CF", secondary: "#D4BEF1", tertiary: "#C4ABE9" },
  "template-55": { background: "#F4ECE3", primary: "#FF5B37", secondary: "#0D1116", tertiary: "#FAFAF6" },
  "template-56": { background: "#F2FCF7", primary: "#B82162", secondary: "#243D35", tertiary: "#DFF3E8" },
  "template-57": { background: "#FFFDF8", primary: "#B95135", secondary: "#79766F", tertiary: "#E7DFD4" },
  "template-58": { background: "#222326", primary: "#B9BCC0", secondary: "#A0A1A4", tertiary: "#414246" },
  "template-59": { background: "#FFFFFF", primary: "#2148C6", secondary: "#6B7E9C", tertiary: "#D4DEF1" },
  "template-60": { background: "#FFFDF5", primary: "#EE694B", secondary: "#7F89A3", tertiary: "#D6DDEF" },
  "template-61": { background: "#F7F4EB", primary: "#F4C454", secondary: "#708387", tertiary: "#D5DFDA" },
  "template-62": { background: "#FAF7FC", primary: "#DCE7B4", secondary: "#8A7F90", tertiary: "#DDD5DF" },
  "template-63": { background: "#FFFEEE", primary: "#DDE688", secondary: "#83866F", tertiary: "#D7DDBD" },
  "template-64": { background: "#FFF9F8", primary: "#292529", secondary: "#8A7880", tertiary: "#E8DDE0" },
  "template-65": { background: "#FAF7F0", primary: "#4F241F", secondary: "#957970", tertiary: "#DFD2C8" },
  "template-66": { background: "#151E2E", primary: "#A184CF", secondary: "#A4ACBC", tertiary: "#343D4D" },
  "template-67": { background: "#FFF6EC", primary: "#FC633C", secondary: "#80786F", tertiary: "#E5D6CC" },
  "template-68": { background: "#F2FCF7", primary: "#B82162", secondary: "#6C8F81", tertiary: "#CCE6D9" },
  "template-69": { background: "#FFFDF8", primary: "#B95135", secondary: "#79766F", tertiary: "#E7DFD4" },
  "template-70": { background: "#191424", primary: "#FFA052", secondary: "#B6A6C5", tertiary: "#3C304A" },
  "template-71": { background: "#F8F7F0", primary: "#CBF04A", secondary: "#258891", tertiary: "#D9DDCC" },
  "template-72": { background: "#EFE1CC", primary: "#E98D32", secondary: "#817163", tertiary: "#EAD7BF" },
  "template-73": { background: "#F5E8D4", primary: "#F0820B", secondary: "#817A6E", tertiary: "#E3D4C0" },
};
