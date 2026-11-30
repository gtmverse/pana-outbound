// Vendored from olai-frontend/lib/brixSignatureCatalog.ts by scripts/sync-card-render.sh — do not edit here.
import type { SignaturePaletteTokens } from "@/card-render/olai/lib/signaturePalettes";

export type SignatureStyle = "design" | "minimalist";

export const BRIX_ART_WIDTH = 560;
export const BRIX_ART_HEIGHT = 206;

export const BRIX_TOKENS = {
  ink: "#211f54",
  muted: "#737f94",
  surface: "#f8fbff",
  border: "#f4f7fb",
  accent: "#E56339",
  white: "#ffffff",
  shadow: "0px 7px 8px 0px rgba(85,108,135,0.07)",
} as const;

export const BRIX_SWATCHES = [
  BRIX_TOKENS.ink,
  BRIX_TOKENS.muted,
  BRIX_TOKENS.surface,
  BRIX_TOKENS.accent,
];

/** Tokens from the provided HTML (no watermark). */
export const WELING_TOKENS = {
  mint: "#b9edc9",
  green: "#51d875",
  blue: "#001ee8",
  text: "#111111",
  portrait: "#d7eadf",
} as const;

export type WelingColors = {
  mint: string;
  green: string;
  blue: string;
  text: string;
  portrait: string;
};

export function welingColorsFromPalette(
  palette?: SignaturePaletteTokens | null,
): WelingColors {
  if (!palette) return { ...WELING_TOKENS };
  const accent = palette.accent || WELING_TOKENS.blue;
  return {
    mint: palette.surface || WELING_TOKENS.mint,
    green: accent,
    blue: accent,
    text: palette.text || WELING_TOKENS.text,
    portrait: palette.surface || WELING_TOKENS.portrait,
  };
}

export const WELING_SWATCHES = [
  WELING_TOKENS.mint,
  WELING_TOKENS.green,
  WELING_TOKENS.blue,
  WELING_TOKENS.text,
];

export const HTML_01_LAYOUT_ID = "html-01";
export const HTML_01_WIDTH = 560;
export const HTML_01_HEIGHT = Math.round((560 * 678) / 1222);
export const HTML_01_PAD = 20;
export const HTML_01_BORDER = 1;
export const HTML_01_PHOTO_RATIO = 0.35;
export const HTML_01_TOP_RATIO = 0.66;
export const HTML_01_RADIUS = 20;
export const HTML_01_INNER_RADIUS = 12;

/** Classic split: circular photo + name | logo + contacts. No watermark. */
export const HTML_02_LAYOUT_ID = "html-02";
export const HTML_02_WIDTH = 560;
export const HTML_02_HEIGHT = 208;
export const HTML_02_PAD_Y = 28;
export const HTML_02_PAD_X = 32;
export const HTML_02_PHOTO = 80;
export const HTML_02_RADIUS = 24;
export const HTML_02_LEFT_W = 196;

export const CLASSIC_SPLIT_TOKENS = {
  surface: "#ffffff",
  text: "#3a2428",
  accent: "#ef5c8d",
} as const;

export type ClassicSplitColors = {
  surface: string;
  text: string;
  accent: string;
};

export function classicSplitColorsFromPalette(
  palette?: SignaturePaletteTokens | null,
): ClassicSplitColors {
  if (!palette) return { ...CLASSIC_SPLIT_TOKENS };
  return {
    surface: palette.surface || CLASSIC_SPLIT_TOKENS.surface,
    text: palette.text || CLASSIC_SPLIT_TOKENS.text,
    accent: palette.accent || CLASSIC_SPLIT_TOKENS.accent,
  };
}

export const CLASSIC_SPLIT_SWATCHES = [
  CLASSIC_SPLIT_TOKENS.surface,
  CLASSIC_SPLIT_TOKENS.text,
  CLASSIC_SPLIT_TOKENS.accent,
];

/** Logo left, name + contacts right. No watermark. */
export const HTML_03_LAYOUT_ID = "html-03";
export const HTML_03_WIDTH = 560;
export const HTML_03_HEIGHT = 188;
export const HTML_03_PAD_Y = 28;
export const HTML_03_PAD_X = 36;
export const HTML_03_RADIUS = 24;
export const HTML_03_LEFT_W = 188;

export const LOGO_SPLIT_TOKENS = {
  surface: "#ffffff",
  text: "#12141a",
  accent: "#E56339",
  line: "#e6eaf2",
} as const;

export type LogoSplitColors = {
  surface: string;
  text: string;
  accent: string;
  line: string;
};

export function logoSplitColorsFromPalette(
  palette?: SignaturePaletteTokens | null,
): LogoSplitColors {
  if (!palette) return { ...LOGO_SPLIT_TOKENS };
  return {
    surface: palette.surface || LOGO_SPLIT_TOKENS.surface,
    text: palette.text || LOGO_SPLIT_TOKENS.text,
    accent: palette.accent || LOGO_SPLIT_TOKENS.accent,
    line: palette.border || LOGO_SPLIT_TOKENS.line,
  };
}

export const LOGO_SPLIT_SWATCHES = [
  LOGO_SPLIT_TOKENS.surface,
  LOGO_SPLIT_TOKENS.text,
  LOGO_SPLIT_TOKENS.accent,
  LOGO_SPLIT_TOKENS.line,
];

/** Rounded portrait + logo badge | name + contacts. No watermark. */
export const HTML_04_LAYOUT_ID = "html-04";
export const HTML_04_WIDTH = 560;
export const HTML_04_HEIGHT = 192;
export const HTML_04_PAD_Y = 12;
export const HTML_04_PAD_X = 14;
export const HTML_04_RADIUS = 24;
export const HTML_04_LEFT_W = 176;
export const HTML_04_PHOTO = 168;
export const HTML_04_PHOTO_RADIUS = 20;
export const HTML_04_BADGE_W = 118;
export const HTML_04_BADGE_H = 48;

export const PORTRAIT_BADGE_TOKENS = {
  surface: "#ffffff",
  text: "#0f172a",
  accent: "#E56339",
  ink: "#0b1220",
} as const;

export type PortraitBadgeColors = {
  surface: string;
  text: string;
  accent: string;
  ink: string;
};

export function portraitBadgeColorsFromPalette(
  palette?: SignaturePaletteTokens | null,
): PortraitBadgeColors {
  if (!palette) return { ...PORTRAIT_BADGE_TOKENS };
  return {
    surface: palette.surface || PORTRAIT_BADGE_TOKENS.surface,
    text: palette.text || PORTRAIT_BADGE_TOKENS.text,
    accent: palette.accent || PORTRAIT_BADGE_TOKENS.accent,
    ink: palette.primary || PORTRAIT_BADGE_TOKENS.ink,
  };
}

export const PORTRAIT_BADGE_SWATCHES = [
  PORTRAIT_BADGE_TOKENS.surface,
  PORTRAIT_BADGE_TOKENS.text,
  PORTRAIT_BADGE_TOKENS.accent,
  PORTRAIT_BADGE_TOKENS.ink,
];

export const HTML_05_LAYOUT_ID = "html-05";
export const HTML_06_LAYOUT_ID = "html-06";
export const HTML_07_LAYOUT_ID = "html-07";
export const HTML_08_LAYOUT_ID = "html-08";
export const HTML_09_LAYOUT_ID = "html-09";
export const HTML_10_LAYOUT_ID = "html-10";
export const HTML_11_LAYOUT_ID = "html-11";
export const HTML_12_LAYOUT_ID = "html-12";
export const HTML_13_LAYOUT_ID = "html-13";
export const HTML_14_LAYOUT_ID = "html-14";
export const HTML_15_LAYOUT_ID = "html-15";
export const HTML_16_LAYOUT_ID = "html-16";
export const HTML_17_LAYOUT_ID = "html-17";
export const HTML_18_LAYOUT_ID = "html-18";
export const HTML_19_LAYOUT_ID = "html-19";
export const HTML_20_LAYOUT_ID = "html-20";
export const HTML_21_LAYOUT_ID = "html-21";

export const NEW_SIGNATURE_LAYOUT_IDS = [
  HTML_05_LAYOUT_ID,
  HTML_06_LAYOUT_ID,
  HTML_07_LAYOUT_ID,
  HTML_08_LAYOUT_ID,
  HTML_09_LAYOUT_ID,
  HTML_10_LAYOUT_ID,
  HTML_11_LAYOUT_ID,
  HTML_12_LAYOUT_ID,
  HTML_13_LAYOUT_ID,
  HTML_14_LAYOUT_ID,
  HTML_15_LAYOUT_ID,
  HTML_16_LAYOUT_ID,
  HTML_17_LAYOUT_ID,
  HTML_18_LAYOUT_ID,
  HTML_19_LAYOUT_ID,
  HTML_20_LAYOUT_ID,
  HTML_21_LAYOUT_ID,
] as const;

export const BRIX_PANEL_SWATCHES = ["#1D2733", "#6B625C", "#FFFFFF", "#E56339"];
export const RETAIL_BAR_SWATCHES = ["#ffffff", "#E56339", "#6B625C", "#F3DDD4"];
export const SIGNAL_BAR_SWATCHES = ["#E56339", "#ffffff", "#F8E4D8", "#C2410C"];

export interface BrixLayoutConfig {
  id: string;
  name: string;
  figmaNodeId: string;
  style: SignatureStyle;
  hasLogo: boolean;
  height: number;
  swatches: string[];
  defaultPaletteId?: string;
}

export const BRIX_SIGNATURE_LAYOUTS: BrixLayoutConfig[] = [
  {
    id: HTML_01_LAYOUT_ID,
    name: "Weling Harmonic",
    figmaNodeId: "",
    style: "design",
    hasLogo: true,
    height: HTML_01_HEIGHT,
    swatches: WELING_SWATCHES,
    defaultPaletteId: "mint",
  },
  {
    id: HTML_02_LAYOUT_ID,
    name: "Classic split",
    figmaNodeId: "",
    style: "minimalist",
    hasLogo: true,
    height: HTML_02_HEIGHT,
    swatches: CLASSIC_SPLIT_SWATCHES,
    defaultPaletteId: "rose",
  },
  {
    id: HTML_03_LAYOUT_ID,
    name: "Logo split",
    figmaNodeId: "",
    style: "minimalist",
    hasLogo: true,
    height: HTML_03_HEIGHT,
    swatches: LOGO_SPLIT_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_04_LAYOUT_ID,
    name: "Portrait badge",
    figmaNodeId: "",
    style: "design",
    hasLogo: true,
    height: HTML_04_HEIGHT,
    swatches: PORTRAIT_BADGE_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_05_LAYOUT_ID,
    name: "Portrait panel",
    figmaNodeId: "4609:6200",
    style: "design",
    hasLogo: true,
    height: 210,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_06_LAYOUT_ID,
    name: "Contact pills",
    figmaNodeId: "4609:6213",
    style: "design",
    hasLogo: true,
    height: 210,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_07_LAYOUT_ID,
    name: "Circle portrait",
    figmaNodeId: "4609:6227",
    style: "design",
    hasLogo: true,
    height: 206,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_08_LAYOUT_ID,
    name: "Social bar",
    figmaNodeId: "4609:6823",
    style: "design",
    hasLogo: true,
    height: 188,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_09_LAYOUT_ID,
    name: "Logo bar",
    figmaNodeId: "2:315",
    style: "minimalist",
    hasLogo: true,
    height: 124,
    swatches: RETAIL_BAR_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_10_LAYOUT_ID,
    name: "Photo bar",
    figmaNodeId: "2:337",
    style: "minimalist",
    hasLogo: true,
    height: 136,
    swatches: RETAIL_BAR_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_11_LAYOUT_ID,
    name: "Blue portrait",
    figmaNodeId: "2:89",
    style: "design",
    hasLogo: false,
    height: 152,
    swatches: SIGNAL_BAR_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_12_LAYOUT_ID,
    name: "Profile split",
    figmaNodeId: "4609:7513",
    style: "design",
    hasLogo: true,
    height: 200,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_13_LAYOUT_ID,
    name: "Gradient band",
    figmaNodeId: "4609:7570",
    style: "design",
    hasLogo: false,
    height: 206,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_14_LAYOUT_ID,
    name: "Square portrait",
    figmaNodeId: "4609:7619",
    style: "design",
    hasLogo: false,
    height: 206,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_15_LAYOUT_ID,
    name: "Portrait column",
    figmaNodeId: "4609:10706",
    style: "design",
    hasLogo: true,
    height: 206,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_16_LAYOUT_ID,
    name: "Follow band",
    figmaNodeId: "4609:6841",
    style: "design",
    hasLogo: true,
    height: 206,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_17_LAYOUT_ID,
    name: "QR card",
    figmaNodeId: "4609:6872",
    style: "design",
    hasLogo: true,
    height: 206,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_18_LAYOUT_ID,
    name: "QR portrait",
    figmaNodeId: "4609:7535",
    style: "design",
    hasLogo: true,
    height: 206,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_19_LAYOUT_ID,
    name: "Contact sheet",
    figmaNodeId: "4609:7551",
    style: "design",
    hasLogo: true,
    height: 206,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_20_LAYOUT_ID,
    name: "Quote card",
    figmaNodeId: "",
    style: "design",
    hasLogo: false,
    height: 210,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
  {
    id: HTML_21_LAYOUT_ID,
    name: "Quote split",
    figmaNodeId: "",
    style: "design",
    hasLogo: false,
    height: 220,
    swatches: BRIX_PANEL_SWATCHES,
    defaultPaletteId: "pana",
  },
];

export function isNewSignatureLayout(id?: string | null): boolean {
  return Boolean(id && (NEW_SIGNATURE_LAYOUT_IDS as readonly string[]).includes(id));
}

export function resolveBrixLayoutId(id?: string | null): string {
  if (id && BRIX_SIGNATURE_LAYOUTS.some((row) => row.id === id)) return id;
  return BRIX_SIGNATURE_LAYOUTS[0]?.id || "";
}

export function brixLayoutById(id?: string | null): BrixLayoutConfig | null {
  const resolved = resolveBrixLayoutId(id);
  if (!resolved) return null;
  return BRIX_SIGNATURE_LAYOUTS.find((l) => l.id === resolved) || null;
}
