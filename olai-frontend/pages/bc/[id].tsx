import { useRouter } from "next/router";
import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import Head from "next/head";
import { AlertCircle } from "lucide-react";
import { PageLoader } from "@/components/ui/loader";
import type {
  BusinessCard,
  CardColors,
  LeadCaptureConfig,
} from "@/components/business-cards/types";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import BatIntro, { BAT_INTRO_LAYOUTS } from "@/components/business-cards/BatIntro";
import MadeWithPana from "@/components/business-cards/MadeWithPana";
import PublicLeadCaptureDialog from "@/components/business-cards/PublicLeadCaptureDialog";
import { resolveBusinessCardTemplate } from "@/components/business-cards/templates-config";
import { DEFAULT_COLORS } from "@/components/business-cards/color-palettes";
import { downloadVCardFile } from "@/lib/downloadVCard";
import {
  trackView,
  trackContactDownload,
  trackLinkTap,
  type PublicLinkType,
} from "@/lib/publicCardTracking";

export default function PublicBusinessCardPage() {
  const router = useRouter();
  const { id } = router.query;
  const [card, setCard] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hasRecorded = useRef(false);
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [leadDialogOpen, setLeadDialogOpen] = useState(false);

  const baseUrl =
    typeof window === "undefined"
      ? process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api"
      : "/api/public-proxy";

  const recordScanOnce = useCallback(() => {
    if (typeof id !== "string") return;
    let visitorId = localStorage.getItem("bc_visitor_id");
    if (!visitorId) {
      visitorId = crypto.randomUUID();
      localStorage.setItem("bc_visitor_id", visitorId);
    }

    if (!hasRecorded.current) {
      hasRecorded.current = true;
      fetch(`${baseUrl}/public/business-cards/${id}/scan/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitor_id: visitorId }),
      }).catch(console.error);
      trackView(id);
    }
  }, [baseUrl, id]);

  useEffect(() => {
    document.documentElement.classList.add("bc-public-scrollable");
    return () => document.documentElement.classList.remove("bc-public-scrollable");
  }, []);

  useEffect(() => {
    if (!id) return;

    fetch(`${baseUrl}/public/business-cards/${id}/`)
      .then((res) => {
        if (!res.ok) throw new Error("Card not found");
        return res.json();
      })
      .then((data) => {
        setCard(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [id, baseUrl]);

  useEffect(() => {
    if (!card) return;
    recordScanOnce();
  }, [card, recordScanOnce]);

  const cardTemplate = useMemo(() => {
    if (!card) return resolveBusinessCardTemplate(undefined);
    return resolveBusinessCardTemplate(
      typeof card.layout_id === "string" ? card.layout_id : undefined,
    );
  }, [card]);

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
  }, [card]);

  const handleSaveContact = useCallback(() => {
    if (!card) return;
    // Track first: on iOS the download navigates away (tracking uses keepalive).
    if (typeof id === "string") trackContactDownload(id);
    downloadVCardFile(card, undefined, typeof id === "string" ? id : undefined);
  }, [card, id]);

  useEffect(() => {
    if (typeof id !== "string" || !card) return;
    const classifyHref = (href: string): PublicLinkType => {
      const h = href.toLowerCase();
      if (h.startsWith("mailto:")) return "email";
      if (h.startsWith("tel:") || h.startsWith("sms:")) return "phone";
      if (h.startsWith("geo:") || h.includes("maps.google") || h.includes("google.com/maps"))
        return "address";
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
      trackLinkTap(id, {
        linkType: classifyHref(anchor.href),
        linkUrl: anchor.href,
        linkLabel: label,
      });
    };
    document.addEventListener("click", handler, true);
    return () => document.removeEventListener("click", handler, true);
  }, [id, card]);

  const leadCapture = (card?.lead_capture || {}) as LeadCaptureConfig;
  const showLeadForm = !!(leadCapture.enabled && card);

  const submitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || typeof id !== "string") return;
    setLeadSubmitting(true);
    setLeadError(null);
    try {
      const res = await fetch(`${baseUrl}/public/business-cards/${id}/leads/`, {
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

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-4">
        <PageLoader />
        <p className="text-gray-500 font-medium">Loading contact details...</p>
      </div>
    );
  }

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
      <Head>
        <title>{card.full_name || "Business card"}</title>
      </Head>

      <div className="flex w-full max-w-[420px] flex-shrink-0 flex-col items-center pb-6">
        <div className="relative w-full">
          <BatIntro enabled={BAT_INTRO_LAYOUTS.has(cardTemplate.id)}>
            <BusinessCardPreview
              canvasOnly
              publicSharePage
              form={card as BusinessCard}
              template={cardTemplate}
              colors={cardColors}
              id={String(card.id)}
              bannerImageUrl={card.banner_image_url ?? undefined}
              contentAlignment={card.content_alignment ?? "left"}
              onSaveContact={handleSaveContact}
              onLeadCapture={() => {
                // Connect is the card's CTA: count the tap even if the form isn't sent.
                if (typeof id === "string") {
                  trackLinkTap(id, { linkType: "custom", linkLabel: "Connect" });
                }
                setLeadDialogOpen(true);
              }}
              requireCardActions={card.plan_segment === "individual"}
            />
          </BatIntro>
          {showLeadForm || card.plan_segment === "individual" ? (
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
        <MadeWithPana product="olai" />
      </div>
    </div>
  );
}
