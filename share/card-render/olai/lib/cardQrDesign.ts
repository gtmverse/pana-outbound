// Vendored from olai-frontend/lib/cardQrDesign.ts by scripts/sync-card-render.sh — do not edit here.
import type { CardColors } from "@/card-render/olai/components/business-cards/types";
import {
  DEFAULT_QR_DESIGN,
  normalizeQrDesign,
  type QrCorrectionLevel,
  type QrDesignConfig,
  type QrDotStyle,
} from "@/card-render/olai/lib/qr-design-config";

export type CardQrSettings = {
  shape: QrDotStyle;
  ink: "ink" | "accent";
  logoCenter: boolean;
  quietFrame: boolean;
  correctionLevel: QrCorrectionLevel;
};

export const DEFAULT_CARD_QR: CardQrSettings = {
  shape: "square",
  ink: "ink",
  logoCenter: false,
  quietFrame: false,
  correctionLevel: "M",
};

function isLightHex(hex: string) {
  const raw = hex.replace("#", "");
  if (raw.length !== 6) return false;
  const r = parseInt(raw.slice(0, 2), 16) / 255;
  const g = parseInt(raw.slice(2, 4), 16) / 255;
  const b = parseInt(raw.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55;
}

export function normalizeCardQr(
  input?: Partial<CardQrSettings> | null,
): CardQrSettings {
  if (!input || typeof input !== "object") return { ...DEFAULT_CARD_QR };
  const shape = input.shape;
  const ink = input.ink === "accent" ? "accent" : "ink";
  const level = input.correctionLevel;
  return {
    shape:
      shape === "dots" || shape === "rounded" || shape === "square"
        ? shape
        : DEFAULT_CARD_QR.shape,
    ink,
    logoCenter: Boolean(input.logoCenter),
    quietFrame: Boolean(input.quietFrame),
    correctionLevel:
      level === "L" || level === "M" || level === "Q" || level === "H"
        ? level
        : DEFAULT_CARD_QR.correctionLevel,
  };
}

export function cardQrToDesign(
  settings: CardQrSettings,
  colors: CardColors,
  logoUrl?: string | null,
): QrDesignConfig {
  const accent = colors.primary || "#111827";
  const useAccent = settings.ink === "accent" && !isLightHex(accent);
  const fg = useAccent ? accent : "#111827";
  const logo = (logoUrl || "").trim();
  const withLogo = settings.logoCenter && Boolean(logo);
  return {
    ...DEFAULT_QR_DESIGN,
    dotStyle: settings.shape,
    dotColor: fg,
    cornerSquareStyle: settings.shape === "dots" ? "dot" : settings.shape,
    cornerDotStyle: settings.shape === "dots" ? "dot" : "square",
    cornerColor: fg,
    backgroundColor: "#ffffff",
    backgroundTransparent: false,
    correctionLevel: withLogo ? "H" : settings.correctionLevel,
    logoPreset: withLogo ? "custom" : "none",
    logoDataUrl: withLogo ? logo : null,
  };
}

function isFullQrDesign(
  input?: object | null,
): input is Partial<QrDesignConfig> {
  if (!input || typeof input !== "object") return false;
  return (
    "dotStyle" in input ||
    "dotColor" in input ||
    "cornerSquareStyle" in input ||
    "backgroundColor" in input
  );
}

/** Full QR designer config, with a fallback for older { shape, ink } payloads. */
export function resolveCardQrDesign(
  input: unknown,
  colors: CardColors,
  logoUrl?: string | null,
): QrDesignConfig {
  if (isFullQrDesign(input as object | null)) {
    return normalizeQrDesign(input as Partial<QrDesignConfig>);
  }
  return cardQrToDesign(
    normalizeCardQr(input as Partial<CardQrSettings> | null),
    colors,
    logoUrl,
  );
}

export function isAccentBlocked(accent: string) {
  return isLightHex(accent);
}
