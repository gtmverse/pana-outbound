export type PublicListingStatus = "private" | "pending_review" | "public";

export function isPublicListingToggleOn(
  status: PublicListingStatus | string | null | undefined,
): boolean {
  return status === "pending_review" || status === "public";
}

export function publicListingStatusLabel(
  status: PublicListingStatus | string | null | undefined,
): string | null {
  if (status === "pending_review") return "Pending directory review";
  if (status === "public") return "Listed in directory";
  return null;
}

export const DEFAULT_OWNED_IS_PUBLIC_LISTING = true;

export const PUBLIC_LISTING_FIELD_HINT =
  "When public, your team can share this event on your website. It is also submitted to the event directory for other teams to discover after platform review.";
