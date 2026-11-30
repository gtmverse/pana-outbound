import type { SignatureContent } from "@/lib/emailSignatureLayouts";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api").replace(/\/+$/, "");

function isOurS3Url(url: string | undefined | null) {
  return Boolean(url && url.split("?")[0].includes(".amazonaws.com/"));
}

type CardLike = { id?: string | number; public_slug?: string | null } | null | undefined;

/**
 * Card photos and logos come back as S3 links that expire within hours, so an
 * email or pasted signature would show a broken image the next day. Point them
 * at the public business-card media link instead, which never expires.
 */
export function withStableSignatureImages(
  content: SignatureContent,
  card: CardLike,
): SignatureContent {
  const identifier = String(card?.public_slug || card?.id || "").trim();
  if (!identifier) return content;
  const media = (asset: string) =>
    `${API_URL}/public/business-cards/${encodeURIComponent(identifier)}/media/${asset}/`;
  return {
    ...content,
    photoUrl: isOurS3Url(content.photoUrl) ? media("card_avatar") : content.photoUrl,
    logoUrl: isOurS3Url(content.logoUrl) ? media("company_logo") : content.logoUrl,
  };
}
