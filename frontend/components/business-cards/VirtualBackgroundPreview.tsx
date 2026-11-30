import { QRCodeCanvas } from "qrcode.react";
import { withQrSource } from "@/lib/publicCardTracking";
import type { CardColors } from "./types";
import type { VbQrCorner } from "@/lib/virtualBackgroundDownload";

export type VbQrPreset = "black" | "white" | "brand";

export type { VbQrCorner };

type Props = {
  cardUrl: string;
  colors: CardColors;
  customBgDataUrl?: string | null;
  qrPreset: VbQrPreset;
  showQr: boolean;
  /** Fraction of min video edge (same as export), default 0.14 */
  qrScale: number;
  qrPosition: VbQrCorner;
  showCenterLogo: boolean;
  logoUrl?: string | null;
  className?: string;
};

function qrCanvasPreviewColors(
  qrPreset: VbQrPreset,
  colors: CardColors,
): { fg: string; bg: string } {
  if (qrPreset === "white") {
    return { fg: "#ffffff", bg: "#1a1a1a" };
  }
  if (qrPreset === "brand") {
    return { fg: colors.primary, bg: "#ffffff" };
  }
  return { fg: "#000000", bg: "#ffffff" };
}

function cornerClasses(pos: VbQrCorner): string {
  switch (pos) {
    case "top-left":
      return "top-3 left-3 sm:top-4 sm:left-4";
    case "top-right":
      return "top-3 right-3 sm:top-4 sm:right-4";
    case "bottom-left":
      return "bottom-3 left-3 sm:bottom-4 sm:left-4";
    case "bottom-right":
    default:
      return "bottom-3 right-3 sm:bottom-4 sm:right-4";
  }
}

/** Preview QR pixel size from export scale (0.14 ≈ default). */
function previewQrPixels(qrScale: number): number {
  const s = Math.max(0.06, Math.min(0.28, qrScale));
  return Math.max(48, Math.min(220, Math.round(140 * (s / 0.14))));
}

/**
 * 16:9 frame matching the downloadable virtual background (live preview).
 */
export default function VirtualBackgroundPreview({
  cardUrl,
  colors,
  customBgDataUrl,
  qrPreset,
  showQr,
  qrScale,
  qrPosition,
  showCenterLogo,
  logoUrl,
  className = "",
}: Props) {
  const vbQrPreview = qrCanvasPreviewColors(qrPreset, colors);
  const qrPx = previewQrPixels(qrScale);

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden rounded-xl border border-gray-200 bg-neutral-900 shadow-inner ${className}`}
    >
      {customBgDataUrl ? (
        <img
          src={customBgDataUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(125deg, ${colors.primary}, ${colors.secondary})`,
          }}
        />
      )}

      {showCenterLogo && logoUrl?.trim() ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <img
            src={logoUrl.trim()}
            alt=""
            className="max-h-[38%] max-w-[55%] object-contain drop-shadow-md"
          />
        </div>
      ) : null}

      {showQr ? (
        cardUrl ? (
          <div
            className={`absolute rounded-lg p-2 shadow-lg ${cornerClasses(qrPosition)}`}
            style={{ backgroundColor: vbQrPreview.bg }}
          >
            <QRCodeCanvas
              value={withQrSource(cardUrl)}
              size={qrPx}
              level="M"
              marginSize={1}
              fgColor={vbQrPreview.fg}
              bgColor={vbQrPreview.bg}
            />
          </div>
        ) : (
          <div
            className={`absolute max-w-[88%] rounded-lg border border-white/30 bg-black/40 px-3 py-2 text-xs font-medium leading-snug text-white ${cornerClasses(qrPosition)}`}
          >
            Add a share URL to preview the QR on your background.
          </div>
        )
      ) : null}
    </div>
  );
}
