import { useEffect, useMemo, useState } from "react";
import { useOwnBusinessCard } from "@/components/individual/useOwnBusinessCard";
import { buildFullSignatureHtml } from "@/lib/emailSignatureHtml";
import {
  EMAIL_SIGNATURE_LAYOUTS,
  signatureContentFromCard,
} from "@/lib/emailSignatureLayouts";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { buildStoredSignatureHtml } from "@/lib/signatureDesignHtml";
import { withStableSignatureImages } from "@/lib/signatureEmailImages";
import { loadSignatureDesigns, type StoredSignatureDesign } from "@/lib/signatureStorage";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";

export type SignatureOption = { id: string; name: string; html: string };

/** Id of the signature everyone has from their business card before saving their own. */
export const CARD_SIGNATURE_ID = "business-card";

/**
 * The signatures this user made on the Email signatures page, ready to drop
 * into an email. Designs are kept in this browser, so the list is per device.
 */
export function useMySignatureOptions(workspaceId?: string) {
  const publicOrigin = usePublicSiteOrigin();
  const { card, isLoading, currentUserEmail, currentUserId } =
    useOwnBusinessCard(workspaceId);
  const [designs, setDesigns] = useState<StoredSignatureDesign[]>([]);

  useEffect(() => {
    if (!workspaceId) return;
    setDesigns(loadSignatureDesigns(workspaceId, currentUserId ?? undefined));
  }, [workspaceId, currentUserId]);

  const options = useMemo<SignatureOption[]>(() => {
    const shareUrl = card
      ? getEffectiveShareUrl({
          cardId: card.id,
          publicSlug: card.public_slug,
          workspaceId,
          publicOrigin,
        })
      : "";
    const base = withStableSignatureImages(
      signatureContentFromCard(card, {
        cardUrl: shareUrl,
        emailFallback: currentUserEmail,
      }),
      card,
    );
    const saved = designs.map((design) => ({
      id: design.id,
      name: design.signatureName || "My signature",
      html: buildStoredSignatureHtml(design, base),
    }));
    if (saved.length > 0 || !card) return saved;
    const layoutId = EMAIL_SIGNATURE_LAYOUTS[0]?.id || "";
    return [
      {
        id: CARD_SIGNATURE_ID,
        name: "From my business card",
        html: buildFullSignatureHtml({ layoutId, content: base }),
      },
    ];
  }, [designs, card, workspaceId, publicOrigin, currentUserEmail]);

  return { options, isLoading };
}
