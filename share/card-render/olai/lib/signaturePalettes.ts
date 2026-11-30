// Vendored from olai-frontend/lib/signaturePalettes.ts by scripts/sync-card-render.sh — do not edit here.
export interface SignaturePaletteTokens {
  primary: string;
  secondary: string;
  text: string;
  muted: string;
  accent: string;
  border: string;
  surface: string;
}

export interface SignaturePalette {
  id: string;
  name: string;
  swatches: string[];
  colors: SignaturePaletteTokens;
}

export type SignatureColorKey = "accent" | "text" | "muted" | "surface" | "border";

export const SIGNATURE_COLOR_FIELDS: { key: SignatureColorKey; label: string }[] = [
  { key: "accent", label: "Accent" },
  { key: "text", label: "Text" },
  { key: "muted", label: "Muted" },
  { key: "surface", label: "Surface" },
  { key: "border", label: "Border" },
];

function palette(
  id: string,
  name: string,
  accent: string,
  text: string,
  muted: string,
  surface: string,
  border: string,
  primary = text,
  secondary = accent,
): SignaturePalette {
  return {
    id,
    name,
    swatches: [accent, text, surface, border],
    colors: { primary, secondary, text, muted, accent, border, surface },
  };
}

export const DEFAULT_SIGNATURE_PALETTE: SignaturePalette = palette(
  "mint",
  "Mint",
  "#0f9f6e",
  "#10261c",
  "#4d6b5c",
  "#f3fbf6",
  "#c9ead8",
);

export const SIGNATURE_PALETTES: SignaturePalette[] = [
  palette("pana", "Pana Olai", "#E56339", "#1D2733", "#6B625C", "#FFFFFF", "#E7E5E4", "#1D2733", "#E56339"),
  palette("classic", "BRIX", "#4353ff", "#211f54", "#737f94", "#f8fbff", "#d7e0ea", "#211f54", "#211f54"),
  DEFAULT_SIGNATURE_PALETTE,
  palette("ocean", "Ocean", "#0b6e99", "#0c2430", "#5c7380", "#f3f9fc", "#d3e4ee"),
  palette("indigo", "Indigo", "#4f46e5", "#1e1b4b", "#6b6890", "#f6f6ff", "#dddff5"),
  palette("violet", "Violet", "#7c3aed", "#2e1065", "#7c6b96", "#f8f5ff", "#e4daf5"),
  palette("plum", "Plum", "#9d174d", "#3b1024", "#8a6574", "#fdf5f8", "#f0d5e0"),
  palette("rose", "Rose", "#e11d48", "#3a2428", "#8d6a72", "#fff6f8", "#f3d5de"),
  palette("coral", "Coral", "#e85d4c", "#3a221c", "#8a6a62", "#fff7f5", "#f5ddd6"),
  palette("crimson", "Crimson", "#b91c1c", "#2c1212", "#8a6464", "#fef6f6", "#f0d4d4"),
  palette("amber", "Amber", "#c2410c", "#2c1a0e", "#8a6e58", "#fff8f1", "#f3e0cc"),
  palette("gold", "Gold", "#a16207", "#2a220c", "#7d7356", "#fffbf2", "#efe3c4"),
  palette("emerald", "Emerald", "#047857", "#10261c", "#5c7268", "#f3fbf7", "#cfe8dc"),
  palette("forest", "Forest", "#15803d", "#102214", "#5d7264", "#f4fbf6", "#d3eadb"),
  palette("teal", "Teal", "#0f766e", "#102422", "#5d7572", "#f3fbfa", "#cfe7e4"),
  palette("sky", "Sky", "#0369a1", "#102433", "#5c7382", "#f3f9fc", "#d3e4ef"),
  palette("cobalt", "Cobalt", "#1d4ed8", "#14203a", "#66708a", "#f5f8ff", "#d6e0f5"),
  palette("signal", "Signal", "#226eff", "#14203a", "#66708a", "#f4f7ff", "#d6e2fb"),
  palette("slate", "Slate", "#334155", "#0f172a", "#64748b", "#f8fafc", "#e2e8f0"),
  palette("graphite", "Graphite", "#18181b", "#18181b", "#71717a", "#fafafa", "#e4e4e7"),
  palette("black-white", "Ink", "#111111", "#111111", "#5c5c5c", "#f7f7f7", "#e2e2e2"),
  palette("wine", "Wine", "#7f1d1d", "#2a1212", "#8a6464", "#fdf6f6", "#edd5d5"),
  palette("sand", "Sand", "#9a6b3f", "#2a2118", "#7d7268", "#fbf8f4", "#eadfd2"),
  palette("webflow", "Webflow", "#4353ff", "#1c1c1c", "#6b6b80", "#f4f4ff", "#d9dbf5"),
  palette("airbnb", "Airbnb", "#e0145b", "#340c1a", "#7a5c66", "#fff5f7", "#f5d5df"),
  palette("uber-eats", "Uber Eats", "#06c167", "#142328", "#5c7268", "#f0fdf4", "#cdeed9"),
  palette("retail", "Retail", "#0071ce", "#1a2330", "#6b7280", "#f7f9fc", "#d9e2ee"),
];

export function signaturePaletteById(id?: string | null): SignaturePalette {
  return SIGNATURE_PALETTES.find((row) => row.id === id) || DEFAULT_SIGNATURE_PALETTE;
}

export function signatureColors(
  paletteId?: string | null,
  overrides?: Partial<SignaturePaletteTokens> | null,
): SignaturePaletteTokens {
  const base = signaturePaletteById(paletteId).colors;
  if (!overrides) return base;
  return { ...base, ...overrides };
}

export function withSignatureColor(
  colors: SignaturePaletteTokens,
  key: SignatureColorKey,
  value: string,
): SignaturePaletteTokens {
  const next = { ...colors, [key]: value };
  if (key === "text") next.primary = value;
  if (key === "accent") next.secondary = value;
  return next;
}
