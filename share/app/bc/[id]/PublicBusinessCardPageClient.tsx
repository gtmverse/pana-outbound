"use client";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { resolveCardLogo } from "@/lib/cardBannerLogo";
import { EVENTS_CARD_RENDERER, OLAI_CARD_RENDERER } from "@/lib/cardRenderer";
import { AlertCircle } from "lucide-react";
import type {
  CardColors,
  LeadCaptureConfig,
} from "@/components/business-cards/types";
import PublicLeadCaptureDialog from "@/components/business-cards/PublicLeadCaptureDialog";
import BatIntro, { BAT_INTRO_LAYOUTS } from "@/components/business-cards/BatIntro";
import MadeWithPana from "@/components/business-cards/MadeWithPana";
import { downloadVCardFile } from "@/lib/downloadVCard";
import {
  getVisitorId,
  trackView,
  trackContactDownload,
  trackLinkTap,
  type PublicLinkType,
} from "@/lib/publicCardTracking";
import { API_URL } from "@/lib/api";

type PublicBusinessCardPageClientProps = {
  cardId: string;
  initialCard: Record<string, any> | null;
};

export default function PublicBusinessCardPageClient({
  cardId,
  initialCard,
}: PublicBusinessCardPageClientProps) {
  const [card] = useState(initialCard);
  const [error] = useState<string | null>(initialCard ? null : "Card not found");
  const hasRecorded = useRef(false);
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [leadDialogOpen, setLeadDialogOpen] = useState(false);

  const recordScanOnce = useCallback(() => {
    const visitorId = getVisitorId();

    if (!hasRecorded.current) {
      hasRecorded.current = true;
      fetch(`${API_URL}/public/business-cards/${cardId}/scan/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitor_id: visitorId }),
      }).catch(console.error);
      trackView(cardId);
    }
  }, [cardId]);

  useEffect(() => {
    document.documentElement.classList.add("bc-public-scrollable");
    return () =>
      document.documentElement.classList.remove("bc-public-scrollable");
  }, []);

  useEffect(() => {
    if (!card) return;
    recordScanOnce();
  }, [card, recordScanOnce]);

  // Render with the editor the card was made in, so it matches its preview.
  const individualCard = card?.plan_segment === "individual";
  const renderer = individualCard ? OLAI_CARD_RENDERER : EVENTS_CARD_RENDERER;
  const { resolveBusinessCardTemplate, DEFAULT_COLORS } = renderer;

  const cardTemplate = useMemo(() => {
    if (!card) return resolveBusinessCardTemplate(undefined);
    return resolveBusinessCardTemplate(
      typeof card.layout_id === "string" ? card.layout_id : undefined,
    );
  }, [card, resolveBusinessCardTemplate]);

  const cardColors: CardColors = useMemo(() => {
    const c = card?.colors;
    if (c && typeof c === "object") {
      return {
        ...DEFAULT_COLORS,
        ...c,
        background: c.background ?? DEFAULT_COLORS.background,
        primary: c.primary ?? DEFAULT_COLORS.primary,
        secondary: c.secondary ?? DEFAULT_COLORS.secondary,
        tertiary: c.tertiary ?? DEFAULT_COLORS.tertiary,
      };
    }
    return DEFAULT_COLORS;
  }, [card, DEFAULT_COLORS]);

  const handleSaveContact = useCallback(() => {
    if (!card) return;
    // Track first: on iOS the download navigates away (tracking uses keepalive).
    trackContactDownload(cardId);
    downloadVCardFile(card, cardId);
  }, [card, cardId]);

  useEffect(() => {
    if (!card) return;
    const classifyHref = (href: string): PublicLinkType => {
      const h = href.toLowerCase();
      if (h.startsWith("mailto:")) return "email";
      if (h.startsWith("tel:") || h.startsWith("sms:")) return "phone";
      if (
        h.startsWith("geo:") ||
        h.includes("maps.google") ||
        h.includes("google.com/maps")
      ) {
        return "address";
      }
      if (
        h.includes("linkedin.") ||
        h.includes("twitter.") ||
        h.includes("x.com") ||
        h.includes("instagram.") ||
        h.includes("facebook.") ||
        h.includes("youtube.") ||
        h.includes("tiktok.") ||
        h.includes("github.")
      ) {
        return "social";
      }
      return "url";
    };
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const anchor = target.closest("a") as HTMLAnchorElement | null;
      if (!anchor || !anchor.href) return;
      if (anchor.href.startsWith("javascript:")) return;
      // Save contact clicks a hidden blob:/download link — that's a contact
      // save (tracked separately), not a link tap.
      if (/^(blob|data):/i.test(anchor.href) || anchor.hasAttribute("download")) {
        return;
      }
      const label =
        anchor.getAttribute("aria-label") ||
        anchor.getAttribute("data-link-label") ||
        (anchor.textContent || "").trim().slice(0, 120);
      trackLinkTap(cardId, {
        linkType: classifyHref(anchor.href),
        linkUrl: anchor.href,
        linkLabel: label,
      });
    };
    document.addEventListener("click", handler, true);
    return () => document.removeEventListener("click", handler, true);
  }, [cardId, card]);

  const leadCapture = {
    ...((card?.lead_capture_config || {}) as LeadCaptureConfig),
    ...((card?.lead_capture || {}) as LeadCaptureConfig),
  };
  const showLeadForm = !!(leadCapture.enabled && card);
  const viewCard = card
    ? {
        ...card,
        lead_capture: leadCapture,
        lead_capture_config: leadCapture,
        // Same default as the editors: the product wordmark until a logo is uploaded.
        company_logo: resolveCardLogo(card.company_logo, individualCard),
      }
    : card;

  const submitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadSubmitting(true);
    setLeadError(null);
    try {
      const res = await fetch(`${API_URL}/public/business-cards/${cardId}/leads/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values: formValues }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        let msg = "Could not submit";
        const d = data?.detail;
        if (typeof d === "string") msg = d;
        else if (d && typeof d === "object") {
          const first = Object.values(d)[0];
          msg = Array.isArray(first) ? String(first[0]) : String(first);
        }
        throw new Error(msg);
      }
      setLeadDialogOpen(false);
    } catch (err: any) {
      setLeadError(err.message || "Submit failed");
    } finally {
      setLeadSubmitting(false);
    }
  };

  if (error || !card) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mb-4">
          <AlertCircle className="w-8 h-8 text-red-600" />
        </div>
        <h1 className="text-2xl font-bold text-gray-900">
          Link Invalid or Expired
        </h1>
        <p className="text-gray-500 mt-2 max-w-xs">
          This business card link is no longer active. Please ask the owner for
          a new one.
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center bg-[#ececee] px-4 py-6 sm:px-8 sm:py-10">
      <div className="flex w-full max-w-[420px] flex-shrink-0 flex-col items-center pb-6">
        <div className="relative w-full">
          <BatIntro enabled={BAT_INTRO_LAYOUTS.has(cardTemplate.id)}>
            <renderer.BusinessCardPreview
              canvasOnly
              publicSharePage
              {...(individualCard
                ? { requireCardActions: true }
                : { brandSegment: "team" as const })}
              // eslint-disable-next-line @typescript-eslint/no-explicit-any -- renderer has its own BusinessCard type
              form={(viewCard || card) as any}
              template={cardTemplate}
              colors={cardColors}
              id={String(card.id)}
              bannerImageUrl={card.banner_image_url ?? undefined}
              contentAlignment={card.content_alignment ?? "left"}
              onSaveContact={handleSaveContact}
              onLeadCapture={() => {
                // Connect is the card's CTA: count the tap even if the form isn't sent.
                trackLinkTap(cardId, { linkType: "custom", linkLabel: "Connect" });
                if (showLeadForm) setLeadDialogOpen(true);
              }}
            />
          </BatIntro>
          {showLeadForm ? (
            <PublicLeadCaptureDialog
              open={leadDialogOpen}
              onOpenChange={(open) => {
                setLeadDialogOpen(open);
                if (open) setLeadError(null);
              }}
              leadCapture={leadCapture}
              primaryColor={cardColors.primary}
              cardDisplayName={card.full_name || undefined}
              formValues={formValues}
              setFormValues={setFormValues}
              onSubmit={submitLead}
              submitting={leadSubmitting}
              error={leadError}
            />
          ) : null}
        </div>
        <MadeWithPana product={individualCard ? "olai" : "events"} />
      </div>
    </div>
  );
}
