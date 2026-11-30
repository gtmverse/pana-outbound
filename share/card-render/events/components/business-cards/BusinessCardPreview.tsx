// Vendored from frontend/components/business-cards/BusinessCardPreview.tsx by scripts/sync-card-render.sh — do not edit here.
import { useRef, useState, useEffect, useMemo } from "react";
import useSWR from "swr";
import {
  BusinessCard,
  BusinessCardTemplate,
  CardColors,
  ContentAlignment,
  TemplateProps,
} from "./types";
import { getTemplateComponent } from "./templates";
import { JsonCard, type CardDoc } from "./templates/JsonCardTemplate";
import { DEFAULT_COLORS } from "./color-palettes";
import { IndividualCardActionFallback } from "./individualCardActions";
import { useQrValueForCard } from "@/card-render/events/lib/usePublicSiteOrigin";
import { getPlanSegmentFromMe } from "@/card-render/events/lib/authConfig";
import {
  defaultCardBrandName,
  resolveCardLogo,
  type CardBrandSegment,
} from "@/card-render/events/lib/cardBrandLogo";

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
  /** Individual plan: every template shows Save contact and a lead capture button. */
  requireCardActions?: boolean;
  /** When true (editor), show link rows even if URL is still empty. */
  includeEmptySocialLinks?: boolean;
  hideQr?: boolean;
  suppressCardQr?: boolean;
  publicSharePage?: boolean;
  /** Product the card belongs to (picks the default logo). Defaults to the signed-in workspace. */
  brandSegment?: CardBrandSegment;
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
  brandSegment,
}: BusinessCardPreviewProps) {
  // Read the cached profile only (no fetcher), so public pages make no extra request.
  const { data: me } = useSWR("user-profile", null);
  const segment: CardBrandSegment =
    brandSegment ?? (me ? getPlanSegmentFromMe(me) : "team");
  const brandedForm = useMemo(
    () => ({
      ...form,
      company_logo: resolveCardLogo(form.company_logo, segment),
      // Templates otherwise fall back to made-up names ("Company", "Forma Studio"…).
      company_name: form.company_name?.trim() || defaultCardBrandName(segment),
    }),
    [form, segment],
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [scaledHeight, setScaledHeight] = useState<number>();

  /** Prefer saved business card id (public /bc/…) over template id passed as `id`. */
  const cardId = (form.id && String(form.id)) || id || "preview";
  const generatedQr = useQrValueForCard(String(cardId));
  const customQr = (form.qr_design?.destination || "").trim();
  const qrValue = customQr || generatedQr;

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
      if (canvasOnly) {
        setScaledHeight(cardH * s);
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(container);
    ro.observe(card);
    return () => ro.disconnect();
  }, [form, orientation, canvasOnly]);

  const design = form.design?.layers?.length ? (form.design as unknown as CardDoc) : null;
  const layoutId = template?.id || "template-13";
  // A card with a custom design draws that instead of its template's layout.
  const TemplateComponent = useMemo(
    () =>
      design
        ? (props: TemplateProps) => <JsonCard doc={design} templateId={layoutId} {...props} />
        : getTemplateComponent(layoutId),
    [design, layoutId],
  );

  return (
    <div
      ref={containerRef}
      className={`card-light-scope relative flex w-full min-h-0 overflow-x-hidden ${
        canvasOnly
          ? "h-auto min-h-0 shrink-0 items-start justify-center overflow-hidden py-0"
          : "h-full items-center justify-center overflow-hidden p-4"
      }`}
      style={
        canvasOnly && scaledHeight ? { height: scaledHeight } : undefined
      }
    >
      <div
        ref={cardRef}
        className={`shrink-0 ${canvasOnly ? "origin-top" : "origin-center"}`}
        style={{ transform: `scale(${scale})` }}
      >
        <div className="flex w-max flex-col">
        <TemplateComponent
          form={brandedForm}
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
            form={brandedForm}
            colors={colors}
            onSaveContact={onSaveContact}
            onLeadCapture={onLeadCapture}
          />
        ) : null}
        </div>
      </div>
    </div>
  );
}
