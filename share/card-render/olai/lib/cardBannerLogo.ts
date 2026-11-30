// Vendored from olai-frontend/lib/cardBannerLogo.ts by scripts/sync-card-render.sh — do not edit here.
import { PANA_OLAI_LOGO_ON_DARK } from "./signatureGallerySample";

/**
 * Onboarding saves the black Pana Olai wordmark as the default company logo.
 * On a card's coloured cover that black text is unreadable, so swap in the
 * white version there. Custom uploaded logos are returned unchanged.
 */
export function bannerLogoSrc(url: string | null | undefined): string {
  const src = (url || "").trim();
  if (/\/pana-olai-black\.svg(?:[?#]|$)/.test(src)) return PANA_OLAI_LOGO_ON_DARK;
  if (/\/pana-space-logo\.svg(?:[?#]|$)/.test(src)) return "/images/pana-space-logo-white.svg";
  return src;
}
