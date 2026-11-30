// Vendored from frontend/components/business-cards/templates/CardQr.tsx by scripts/sync-card-render.sh — do not edit here.
import StyledQrCode from "@/card-render/events/components/qr/StyledQrCode";
import type { BusinessCard, CardColors } from "@/card-render/events/components/business-cards/types";
import { resolveCardQrDesign } from "@/card-render/events/lib/cardQrDesign";

export default function CardQr({
  value,
  form,
  colors,
  size,
  transparent = false,
}: {
  value: string;
  form: BusinessCard;
  colors: CardColors;
  size: number;
  /** Drop the white plate so the code sits on a colored background. */
  transparent?: boolean;
}) {
  const qrValue = (value || "").trim();
  if (!qrValue) return null;
  const logo =
    form.company_logo || form.card_avatar_url || form.avatar_url || "";
  const design = resolveCardQrDesign(form.qr_design, colors, logo);
  const painted = transparent
    ? { ...design, backgroundTransparent: true }
    : design;
  const quiet = transparent ? 0 : Math.max(4, Math.round(size * 0.06));
  return (
    <div data-card-qr="" className="inline-flex">
      <StyledQrCode value={qrValue} design={painted} size={size} margin={quiet} />
    </div>
  );
}
