// Vendored from frontend/lib/signatureGallerySample.ts by scripts/sync-card-render.sh — do not edit here.
import type { SignatureContent } from "@/card-render/events/lib/emailSignatureLayouts";

export const PANA_EVENTS_LOGO = "/images/pana-space-logo.svg";
export const PANA_EVENTS_LOGO_ON_DARK = "/images/pana-space-logo-white.svg";
export const PANA_EVENTS_MARK = "/images/pana-space-icon.svg";

// Backward-compatible aliases
export const PANA_OLAI_LOGO = PANA_EVENTS_LOGO;
export const PANA_OLAI_LOGO_ON_DARK = PANA_EVENTS_LOGO_ON_DARK;
export const PANA_OLAI_MARK = PANA_EVENTS_MARK;

/** Designed default shown on every template thumbnail. The editor still uses the user's card. */
export const SIGNATURE_GALLERY_SAMPLE: SignatureContent = {
  fullName: "Michael Smith",
  designation: "Head of Events & Partnerships",
  companyName: "Pana Outbound",
  phone: "(555) 183-9572",
  email: "hello@panaevents.com",
  websiteLabel: "panaevents.com",
  websiteHref: "https://events.pana.space",
  address: "San Francisco 94105, California",
  tagline: "Connecting leaders and driving engagement at global events and conferences.",
  tagline2: "@mikesmith",
  logoUrl: PANA_EVENTS_LOGO,
  photoUrl: "",
  cardUrl: "https://events.pana.space/bc/demo",
  qrUrl: "",
  socials: {
    instagram: "",
    x: "",
    facebook: "",
    linkedin: "",
  },
};

/** Wordmark that stays visible on a dark plate. */
export function signatureLogoOnDark(logoUrl: string) {
  if (logoUrl === "/images/pana-olai-black.svg") return "/images/pana-olai-white.svg";
  if (!logoUrl || logoUrl === PANA_EVENTS_LOGO) return PANA_EVENTS_LOGO_ON_DARK;
  return logoUrl;
}

/** Square mark for tiny badges, where the full wordmark cannot fit. */
export function signatureLogoMark(logoUrl: string) {
  if (
    !logoUrl ||
    logoUrl === PANA_EVENTS_LOGO ||
    logoUrl === PANA_EVENTS_LOGO_ON_DARK ||
    logoUrl === "/images/pana-olai-black.svg" ||
    logoUrl === "/images/pana-olai-white.svg"
  ) {
    return PANA_EVENTS_MARK;
  }
  return logoUrl;
}
