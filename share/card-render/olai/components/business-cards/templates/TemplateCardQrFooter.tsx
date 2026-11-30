// Vendored from olai-frontend/components/business-cards/templates/TemplateCardQrFooter.tsx by scripts/sync-card-render.sh — do not edit here.
import type { BusinessCard, CardColors } from "../types";
import { DEFAULT_COLORS } from "../color-palettes";
import CardQr from "./CardQr";

/**
 * QR shown in the card body (not on the banner). Renders nothing when `qrValue` is empty.
 */
export default function TemplateCardQrFooter({
  qrValue,
  form,
  colors = DEFAULT_COLORS,
}: {
  qrValue: string;
  form: BusinessCard;
  colors?: CardColors;
}) {
  const v = (qrValue || "").trim();
  if (!v) return null;

  return (
    <div className="mt-5 flex w-full justify-center">
      <CardQr value={v} form={form} colors={colors} size={128} />
    </div>
  );
}
