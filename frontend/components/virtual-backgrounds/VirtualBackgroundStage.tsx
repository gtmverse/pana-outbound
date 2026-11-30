import StyledQrCode from "@/components/qr/StyledQrCode";
import { normalizeQrDesign, type QrDesignConfig } from "@/lib/qr-design-config";
import {
  VIRTUAL_BG_QR_CAPTION,
  type VbQrCorner,
} from "@/lib/virtualBackgroundDownload";
import { cn } from "@/lib/utils";

const CORNER_CLASS: Record<VbQrCorner, string> = {
  "top-right": "right-[3.2%] top-[4.5%]",
  "top-left": "left-[3.2%] top-[4.5%]",
  "bottom-right": "right-[3.2%] bottom-[4.5%]",
  "bottom-left": "left-[3.2%] bottom-[4.5%]",
};

export function VirtualBackgroundStage({
  imageUrl,
  cardUrl,
  className,
  compact = false,
  showQr = true,
  qrPosition = "top-right",
  qrScale = 0.18,
  qrCaption = VIRTUAL_BG_QR_CAPTION,
  qrDesign,
}: {
  imageUrl?: string | null;
  cardUrl?: string;
  className?: string;
  compact?: boolean;
  showQr?: boolean;
  qrPosition?: VbQrCorner;
  qrScale?: number;
  qrCaption?: string;
  qrDesign?: Partial<QrDesignConfig> | null;
}) {
  const design = normalizeQrDesign(qrDesign);
  const widthPct = Math.round(
    Math.min(46, Math.max(16, (qrScale / 0.18) * (compact ? 30 : 23))),
  );
  const cardBg = design.backgroundTransparent ? "#ffffff" : design.backgroundColor;

  return (
    <div
      className={cn(
        "relative aspect-video w-full overflow-hidden bg-neutral-200",
        className,
      )}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-stone-300 to-stone-500" />
      )}
      {showQr ? (
        <div
          className={cn(
            "absolute flex flex-col items-center shadow-lg",
            compact ? "rounded-md px-[4%] py-[5%]" : "rounded-xl px-3 py-2.5 shadow-xl sm:px-4 sm:py-3",
            CORNER_CLASS[qrPosition],
          )}
          style={{ width: `${widthPct}%`, backgroundColor: cardBg }}
        >
          {qrCaption.trim() ? (
            <p
              className={cn(
                "text-center font-medium leading-tight text-neutral-500",
                compact ? "mb-[8%] text-[7px]" : "mb-2 text-[11px] sm:text-xs",
              )}
            >
              {qrCaption}
            </p>
          ) : null}
          {cardUrl ? (
            <div className="w-full [&>div]:!h-auto [&>div]:!w-full">
              <StyledQrCode
                value={cardUrl}
                design={design}
                size={compact ? 120 : 280}
                margin={0}
              />
            </div>
          ) : (
            <div className="grid aspect-square w-full place-items-center text-center text-[10px] text-neutral-400">
              Select a card
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
