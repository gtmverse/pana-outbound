import { QRCodeCanvas } from "qrcode.react";
import type { BusinessCard, CardColors } from "@/components/business-cards/types";

/**
 * Share-app QR for card templates. Uses qrcode.react (no qr-code-styling).
 * Matches the CardQr props surface used by synced frontend templates.
 */
export default function CardQr({
  value,
  size,
  transparent = false,
}: {
  value: string;
  form: BusinessCard;
  colors: CardColors;
  size: number;
  transparent?: boolean;
}) {
  const qrValue = (value || "").trim();
  if (!qrValue) return null;

  const quiet = transparent ? 0 : Math.max(4, Math.round(size * 0.06));

  return (
    <div
      className={transparent ? undefined : "rounded-md bg-white"}
      style={transparent ? undefined : { padding: quiet }}
    >
      <QRCodeCanvas
        value={qrValue}
        size={size}
        level="M"
        fgColor="#111827"
        bgColor={transparent ? "transparent" : "#ffffff"}
        includeMargin={false}
      />
    </div>
  );
}
