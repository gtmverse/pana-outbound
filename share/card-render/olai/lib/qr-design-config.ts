// Vendored from olai-frontend/lib/qr-design-config.ts by scripts/sync-card-render.sh — do not edit here.
export type QrDotStyle =
  | "square"
  | "dots"
  | "rounded"
  | "extra-rounded"
  | "classy"
  | "classy-rounded";

export type QrCornerStyle =
  | "square"
  | "dot"
  | "extra-rounded"
  | "rounded"
  | "dots"
  | "classy"
  | "classy-rounded";

export type QrCorrectionLevel = "L" | "M" | "Q" | "H";

export type QrDesignConfig = {
  dotStyle: QrDotStyle;
  dotColor: string;
  cornerSquareStyle: QrCornerStyle;
  cornerDotStyle: QrCornerStyle;
  cornerColor: string;
  backgroundColor: string;
  backgroundTransparent: boolean;
  correctionLevel: QrCorrectionLevel;
  logoPreset: string;
  logoDataUrl: string | null;
};

export const DEFAULT_QR_DESIGN: QrDesignConfig = {
  dotStyle: "square",
  dotColor: "#111827",
  cornerSquareStyle: "square",
  cornerDotStyle: "square",
  cornerColor: "#111827",
  backgroundColor: "#ffffff",
  backgroundTransparent: false,
  correctionLevel: "Q",
  logoPreset: "none",
  logoDataUrl: null,
};

export const QR_DOT_STYLES: { id: QrDotStyle; label: string }[] = [
  { id: "square", label: "Square" },
  { id: "rounded", label: "Rounded" },
  { id: "extra-rounded", label: "Soft" },
  { id: "dots", label: "Dots" },
  { id: "classy", label: "Classy" },
  { id: "classy-rounded", label: "Classy round" },
];

export const QR_CORNER_SQUARE_STYLES: { id: QrCornerStyle; label: string }[] = [
  { id: "square", label: "Square" },
  { id: "rounded", label: "Rounded" },
  { id: "extra-rounded", label: "Soft" },
  { id: "dot", label: "Circle" },
  { id: "dots", label: "Dots" },
  { id: "classy", label: "Classy" },
  { id: "classy-rounded", label: "Classy round" },
];

export const QR_CORNER_DOT_STYLES: { id: QrCornerStyle; label: string }[] = [
  { id: "square", label: "Square" },
  { id: "rounded", label: "Rounded" },
  { id: "dot", label: "Circle" },
  { id: "dots", label: "Dots" },
  { id: "classy", label: "Classy" },
  { id: "classy-rounded", label: "Classy round" },
];

export const QR_CORRECTION_LEVELS: {
  id: QrCorrectionLevel;
  label: string;
  percent: string;
  description: string;
}[] = [
  { id: "Q", label: "Level Q", percent: "25%", description: "Recommended" },
  { id: "H", label: "Level H", percent: "30%", description: "High recovery" },
  { id: "M", label: "Level M", percent: "15%", description: "Balanced" },
  { id: "L", label: "Level L", percent: "7%", description: "Compact" },
];

function svgLogo(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const QR_LOGO_PRESETS: { id: string; label: string; image: string | null }[] = [
  { id: "none", label: "None", image: null },
  {
    id: "scan-me",
    label: "Scan me",
    image: svgLogo(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="56" fill="#fff" stroke="#111827" stroke-width="4"/><text x="60" y="58" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="700" fill="#111827">SCAN</text><text x="60" y="78" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="700" fill="#111827">ME</text></svg>`,
    ),
  },
  {
    id: "link",
    label: "Link",
    image: svgLogo(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="24" fill="#6366f1"/><path d="M45 60h30M60 45v30" stroke="#fff" stroke-width="8" stroke-linecap="round"/><circle cx="42" cy="60" r="10" fill="none" stroke="#fff" stroke-width="6"/><circle cx="78" cy="60" r="10" fill="none" stroke="#fff" stroke-width="6"/></svg>`,
    ),
  },
  {
    id: "wifi",
    label: "WiFi",
    image: svgLogo(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="24" fill="#0ea5e9"/><path d="M24 48c24-20 48-20 72 0M36 62c16-12 32-12 48 0M48 76c8-6 16-6 24 0M58 88h4v8h-4z" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/></svg>`,
    ),
  },
  {
    id: "email",
    label: "Email",
    image: svgLogo(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="24" fill="#f59e0B"/><rect x="22" y="34" width="76" height="52" rx="8" fill="#fff"/><path d="M22 42l38 28 38-28" fill="none" stroke="#f59e0B" stroke-width="6" stroke-linejoin="round"/></svg>`,
    ),
  },
  {
    id: "location",
    label: "Location",
    image: svgLogo(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="24" fill="#ef4444"/><path d="M60 24c-16 0-28 12-28 28 0 22 28 44 28 44s28-22 28-44c0-16-12-28-28-28z" fill="#fff"/><circle cx="60" cy="52" r="10" fill="#ef4444"/></svg>`,
    ),
  },
];

export function resolveLogoImage(design: QrDesignConfig): string | undefined {
  if (design.logoDataUrl) return design.logoDataUrl;
  const preset = QR_LOGO_PRESETS.find((p) => p.id === design.logoPreset);
  return preset?.image || undefined;
}

/** qr-code-styling defaults saveAsBlob=true, which XHR-fetches logos and breaks data-URL previews. */
export function buildLogoImageOptions(logo: string, size = 280) {
  const margin = size < 120 ? 2 : size < 180 ? 4 : 6;
  const imageSize = size < 120 ? 0.24 : 0.34;
  return {
    margin,
    imageSize,
    hideBackgroundDots: true,
    saveAsBlob: false,
    ...(logo.startsWith("http") ? { crossOrigin: "anonymous" as const } : {}),
  };
}

export function normalizeQrDesign(
  input?: Partial<QrDesignConfig> | null,
): QrDesignConfig {
  if (!input || typeof input !== "object") {
    return { ...DEFAULT_QR_DESIGN };
  }
  return {
    ...DEFAULT_QR_DESIGN,
    ...input,
  };
}

type StylingOptions = Record<string, unknown>;

export function buildQrStylingOptions(
  data: string,
  design: QrDesignConfig,
  size = 280,
  margin = 8,
  extras?: { imageSize?: number; imageMargin?: number },
): StylingOptions {
  const logo = resolveLogoImage(design);
  const normalized = normalizeQrDesign(design);

  return {
    width: size,
    height: size,
    type: "svg",
    data,
    margin,
    qrOptions: {
      errorCorrectionLevel: normalized.correctionLevel,
    },
    dotsOptions: {
      type: normalized.dotStyle,
      color: normalized.dotColor,
    },
    cornersSquareOptions: {
      type: normalized.cornerSquareStyle,
      color: normalized.cornerColor,
    },
    cornersDotOptions: {
      type: normalized.cornerDotStyle,
      color: normalized.cornerColor,
    },
    backgroundOptions: {
      color: normalized.backgroundTransparent
        ? "rgba(255,255,255,0)"
        : normalized.backgroundColor,
    },
    ...(logo
      ? {
          image: logo,
          imageOptions: {
            ...buildLogoImageOptions(logo, size),
            ...(extras?.imageSize != null ? { imageSize: extras.imageSize } : {}),
            ...(extras?.imageMargin != null ? { margin: extras.imageMargin } : {}),
          },
        }
      : {}),
  };
}

export async function styledQrToDataUrl(
  data: string,
  design: QrDesignConfig,
  size = 640,
  margin = 0,
  extras?: { imageSize?: number; imageMargin?: number },
): Promise<string> {
  const QRCodeStyling = (await import("qr-code-styling")).default;
  const qr = new QRCodeStyling({
    ...buildQrStylingOptions(data, normalizeQrDesign(design), size, margin, extras),
    type: "canvas",
  } as ConstructorParameters<typeof QRCodeStyling>[0]);
  const raw = await qr.getRawData("png");
  if (!raw) throw new Error("QR export failed");
  const blob =
    raw instanceof Blob
      ? raw
      : new Blob([Uint8Array.from(raw).buffer]);
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("QR export failed"));
    reader.readAsDataURL(blob);
  });
}

export async function downloadStyledQr(
  data: string,
  design: QrDesignConfig,
  format: "png" | "svg",
  filename: string,
): Promise<void> {
  const QRCodeStyling = (await import("qr-code-styling")).default;
  const qr = new QRCodeStyling({
    ...buildQrStylingOptions(data, design, 1024),
    type: format === "svg" ? "svg" : "canvas",
  });
  const base = filename.replace(/\.(png|svg)$/i, "");
  await qr.download({ name: base, extension: format });
}
