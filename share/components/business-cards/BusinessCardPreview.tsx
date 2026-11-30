import { useRef, useState, useEffect } from "react";
import {
  BusinessCard,
  BusinessCardTemplate,
  CardColors,
  ContentAlignment,
} from "./types";
import { getTemplateComponent } from "./templates";
import { DEFAULT_COLORS } from "./color-palettes";
import { useQrValueForCard } from "@/lib/usePublicSiteOrigin";
import { withQrSource } from "@/lib/publicCardTracking";
import { IndividualCardMode } from "./cardActionMode";
import { IndividualCardActionFallback } from "./individualCardActions";

interface BusinessCardPreviewProps {
  form: BusinessCard;
  template?: BusinessCardTemplate;
  colors?: CardColors;
  id: string;
  bannerImageUrl?: string;
  contentAlignment?: ContentAlignment;
  /** No outer padding — card only (e.g. template editor on grey canvas). */
  canvasOnly?: boolean;
  onSaveContact?: () => void;
  /** When lead capture is enabled on the card, second CTA on portrait templates. */
  onLeadCapture?: () => void;
  /** Individual plan: Save contact stays, Connect shows only while the lead form is on. */
  requireCardActions?: boolean;
  /** When true (editor), show link rows even if URL is still empty. */
  includeEmptySocialLinks?: boolean;
  hideQr?: boolean;
  suppressCardQr?: boolean;
  publicSharePage?: boolean;
}

export default function BusinessCardPreview({
  form,
  template,
  colors = DEFAULT_COLORS,
  id,
  bannerImageUrl,
  contentAlignment: contentAlignmentProp,
  canvasOnly = false,
  onSaveContact,
  onLeadCapture,
  requireCardActions = false,
  includeEmptySocialLinks = false,
  hideQr = false,
  suppressCardQr = false,
  publicSharePage = false,
}: BusinessCardPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  const cardId = (form.id && String(form.id)) || id || "preview";
  const generatedQr = useQrValueForCard(String(cardId));
  const customQr = (form.qr_design?.destination || "").trim();
  const qrValue = customQr ? withQrSource(customQr) : generatedQr;

  const orientation = template?.orientation ?? "landscape";

  useEffect(() => {
    const container = containerRef.current;
    const card = cardRef.current;
    if (!container || !card) return;
    const updateScale = () => {
      const { clientWidth: cw, clientHeight: ch } = container;
      const { offsetWidth: cardW, offsetHeight: cardH } = card;
      if (cw <= 0 || cardW <= 0 || cardH <= 0) return;
      if (!canvasOnly && ch <= 0) return;
      // Scale to fit width (editor canvas); height scrolls — avoids vertical centering clipping the top
      const s = canvasOnly
        ? Math.min(cw / cardW, 1)
        : Math.min(cw / cardW, ch / cardH, 1);
      setScale(s);
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(container);
    ro.observe(card);
    return () => ro.disconnect();
  }, [form, orientation, canvasOnly]);

  const TemplateComponent = template
    ? getTemplateComponent(template.id)
    : getTemplateComponent("template-13");

  return (
    <div
      ref={containerRef}
      className={`relative flex w-full min-h-0 overflow-x-hidden ${
        canvasOnly
          ? "h-auto min-h-0 shrink-0 items-start justify-center py-0"
          : "h-full items-center justify-center overflow-hidden p-4"
      }`}
    >
      <div
        ref={cardRef}
        className={`shrink-0 ${canvasOnly ? "origin-top" : "origin-center"}`}
        style={{ transform: `scale(${scale})` }}
      >
        <IndividualCardMode enabled={requireCardActions}>
        <div className="flex w-max flex-col">
        <TemplateComponent
          form={form}
          qrValue={qrValue}
          colors={colors}
          bannerImageUrl={bannerImageUrl}
          contentAlignment={
            contentAlignmentProp ?? form.content_alignment ?? "left"
          }
          onSaveContact={onSaveContact}
          onLeadCapture={onLeadCapture}
          requireCardActions={requireCardActions}
          includeEmptySocialLinks={includeEmptySocialLinks}
          hideQr={hideQr}
          suppressCardQr={suppressCardQr}
          publicSharePage={publicSharePage}
        />
        {requireCardActions ? (
          <IndividualCardActionFallback
            layoutId={template?.id}
            form={form}
            colors={colors}
            onSaveContact={onSaveContact}
            onLeadCapture={onLeadCapture}
          />
        ) : null}
        </div>
        </IndividualCardMode>
      </div>
    </div>
  );
}
