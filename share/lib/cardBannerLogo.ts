const PANA_EVENTS_LOGO = "/images/pana-space-logo.svg";
const PANA_EVENTS_LOGO_ON_DARK = "/images/pana-space-logo-white.svg";
const PANA_OLAI_LOGO = "/images/pana-olai-black.svg";
const PANA_OLAI_LOGO_ON_DARK = "/images/pana-olai-white.svg";

const DEFAULT_LOGO_FILES = [
  "pana-space-logo.svg",
  "pana-space-logo-white.svg",
  "pana-space.svg",
  "pana-space-white.svg",
  "pana-olai-black.svg",
  "pana-olai-white.svg",
];

/** True for the default Pana wordmarks older cards saved as `company_logo`. */
export function isDefaultPanaLogo(url: string | null | undefined): boolean {
  const src = (url || "").trim().split(/[?#]/)[0];
  if (!src) return false;
  return DEFAULT_LOGO_FILES.some((file) => src.endsWith(`/images/${file}`));
}

/**
 * Card brand logo: the uploaded company logo, or the product's own wordmark
 * (Pana Olai for individual cards, Pana Outbound for team cards).
 */
export function resolveCardLogo(
  url: string | null | undefined,
  individual: boolean,
): string {
  const src = (url || "").trim();
  if (src && !isDefaultPanaLogo(src)) return src;
  return individual ? PANA_OLAI_LOGO : PANA_EVENTS_LOGO;
}

/** Product name shown when a card has no company of its own. */
export function defaultCardBrandName(individual: boolean): string {
  return individual ? "Pana Olai" : "Pana Outbound";
}

/**
 * The default Pana wordmarks are black; on a card's coloured cover swap in the
 * white version. Custom uploaded logos are returned unchanged.
 */
export function bannerLogoSrc(url: string | null | undefined): string {
  const src = (url || "").trim();
  if (/\/pana-olai-black\.svg(?:[?#]|$)/.test(src)) return PANA_OLAI_LOGO_ON_DARK;
  if (/\/pana-space-logo\.svg(?:[?#]|$)/.test(src)) return PANA_EVENTS_LOGO_ON_DARK;
  return src;
}
