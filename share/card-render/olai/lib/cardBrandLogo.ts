// Vendored from olai-frontend/lib/cardBrandLogo.ts by scripts/sync-card-render.sh — do not edit here.
/**
 * Business card brand logo: the member's uploaded company logo, or the product's
 * own wordmark (Pana Outbound for team workspaces, Pana Olai for individual ones).
 *
 * Older cards saved one of the default Pana wordmarks as `company_logo`; those
 * count as "no logo" so each product shows its own mark.
 */

export type CardBrandSegment = "team" | "individual";

export const PANA_EVENTS_CARD_LOGO = "/images/pana-space-logo.svg";
export const PANA_EVENTS_CARD_LOGO_ON_DARK = "/images/pana-space-logo-white.svg";
export const PANA_OLAI_CARD_LOGO = "/images/pana-olai-black.svg";
export const PANA_OLAI_CARD_LOGO_ON_DARK = "/images/pana-olai-white.svg";

const DEFAULT_LOGO_FILES = [
  "pana-space-logo.svg",
  "pana-space-logo-white.svg",
  "pana-space.svg",
  "pana-space-white.svg",
  "pana-olai-black.svg",
  "pana-olai-white.svg",
];

export function isDefaultPanaLogo(url: string | null | undefined): boolean {
  const src = (url || "").trim().split(/[?#]/)[0];
  if (!src) return false;
  return DEFAULT_LOGO_FILES.some((file) => src.endsWith(`/images/${file}`));
}

/** Product name shown when a card has no company of its own. */
export function defaultCardBrandName(segment: CardBrandSegment): string {
  return segment === "individual" ? "Pana Olai" : "Pana Outbound";
}

export function defaultCardLogo(segment: CardBrandSegment): string {
  return segment === "individual" ? PANA_OLAI_CARD_LOGO : PANA_EVENTS_CARD_LOGO;
}

/** Uploaded logo when set; otherwise the product's default wordmark. */
export function resolveCardLogo(
  url: string | null | undefined,
  segment: CardBrandSegment,
): string {
  const src = (url || "").trim();
  return src && !isDefaultPanaLogo(src) ? src : defaultCardLogo(segment);
}

/** Value to save: never persist a default wordmark, so the product decides at render time. */
export function persistableCardLogo(url: string | null | undefined): string {
  const src = (url || "").trim();
  return isDefaultPanaLogo(src) ? "" : src;
}

const SAMPLE_TEXT_FIELDS = ["card_title", "designation", "bio", "location"] as const;

/**
 * Template sample cards use fictional companies ("Alder & Co.", "Ingoude Company"…).
 * Show our own brand instead: the product name and logo, with any mention of the
 * fictional company in the sample copy swapped for it.
 */
export function brandSampleCard<T extends {
  company_name?: string;
  company_logo?: string;
  card_title?: string;
  designation?: string;
  bio?: string;
  location?: string;
}>(sample: T, segment: CardBrandSegment): T {
  const brand = defaultCardBrandName(segment);
  const fictional = (sample.company_name || "").trim();
  const branded: T = {
    ...sample,
    company_name: brand,
    company_logo: defaultCardLogo(segment),
  };
  if (!fictional || fictional === brand) return branded;
  const pattern = new RegExp(fictional.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  for (const field of SAMPLE_TEXT_FIELDS) {
    const value = branded[field];
    if (typeof value === "string") {
      (branded as Record<string, unknown>)[field] = value.replace(pattern, brand);
    }
  }
  return branded;
}
