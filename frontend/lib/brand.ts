/**
 * Product branding. Change the name here and it updates across the app
 * (logo text, page titles, auth screens, onboarding).
 */
export const BRAND_NAME = "thalir";
export const BRAND_SHORT_NAME = "thalir";
export const BRAND_TAGLINE = "Your AI outbound agent — finds clients while you sleep";
export const BRAND_DESCRIPTION =
  "Enter your website. The agent learns what you sell, finds the people who buy it, writes each a personal email, handles replies and books meetings.";
export const BRAND_ICON = "/images/pana-space-icon.svg";
/** Full wordmark, dark text: for light backgrounds. */
export const BRAND_WORDMARK = "/images/thalir-wordmark.png";
/** Full wordmark, white text: for dark backgrounds. */
export const BRAND_WORDMARK_WHITE = "/images/thalir-wordmark-white.png";

export function pageTitle(title?: string): string {
  return title ? `${title} · ${BRAND_NAME}` : BRAND_NAME;
}
