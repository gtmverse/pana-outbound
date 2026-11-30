import { useEffect, useRef, useState, type ReactNode } from "react";
import toast from "react-hot-toast";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Button } from "@/components/ui/button";
import { SignatureArt } from "@/components/email-signature/SignatureArt";
import type { BusinessCard } from "@/components/business-cards/types";
import {
  EMAIL_SIGNATURE_LAYOUTS,
  signatureContentFromCard,
} from "@/lib/emailSignatureLayouts";
import {
  buildFullSignatureHtml,
  buildSignatureLayoutPlainText,
  copySignatureToClipboard,
} from "@/lib/emailSignatureHtml";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";

const PREVIEW_WIDTH = 300;
const SIGNATURE_WIDTH = 560;

/** Signature drawn at email width, scaled down to fit a grid tile. */
function ScaledSignature({ children }: { children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(120);
  const scale = PREVIEW_WIDTH / SIGNATURE_WIDTH;

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const measure = () => setHeight(Math.ceil(content.scrollHeight * scale));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [scale, children]);

  return (
    <div className="pointer-events-none select-none overflow-hidden" style={{ width: PREVIEW_WIDTH, height }}>
      <div ref={contentRef} style={{ width: SIGNATURE_WIDTH, transform: `scale(${scale})`, transformOrigin: "top left" }}>
        {children}
      </div>
    </div>
  );
}

/**
 * Every member's email signature, built from their business card in the default layout.
 * (Members' own saved designs live in their browser, so the team view uses card details.)
 */
export function TeamSignaturesGrid({ cards, workspaceId }: { cards: BusinessCard[]; workspaceId?: string }) {
  const publicOrigin = usePublicSiteOrigin();
  const layoutId = EMAIL_SIGNATURE_LAYOUTS[0]?.id;

  const contentFor = (card: BusinessCard) =>
    signatureContentFromCard(card, {
      cardUrl: getEffectiveShareUrl({
        cardId: card.id,
        publicSlug: card.public_slug,
        workspaceId,
        publicOrigin,
      }),
      emailFallback: card.work_email || "",
    });

  async function copy(card: BusinessCard) {
    if (!layoutId) return;
    const content = contentFor(card);
    const mode = await copySignatureToClipboard(
      buildFullSignatureHtml({ layoutId, content }),
      buildSignatureLayoutPlainText(content),
    );
    toast.success(mode === "html" ? "Signature copied" : "Signature text copied");
  }

  if (!layoutId) return null;

  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map((card) => {
        const name = card.full_name?.trim() || card.user_name?.trim() || "Untitled card";
        return (
          <div key={card.id} className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-center gap-2.5 px-4 py-3.5">
              <UserAvatar name={name} email={card.work_email} toneSeed={`${card.user_name}|${card.work_email}`} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-gray-900">{name}</p>
                {card.work_email ? <p className="truncate text-xs text-gray-500">{card.work_email}</p> : null}
              </div>
            </div>
            <div className="flex min-h-[150px] flex-1 items-center justify-center bg-[#f7f3ed] p-3">
              <ScaledSignature>
                <SignatureArt layoutId={layoutId} content={contentFor(card)} />
              </ScaledSignature>
            </div>
            <div className="px-3 py-3">
              <Button type="button" size="sm" onClick={() => void copy(card)}>
                Copy signature
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
