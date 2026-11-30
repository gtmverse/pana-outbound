// Vendored from olai-frontend/lib/signatureGallerySample.ts by scripts/sync-card-render.sh — do not edit here.
import type { SignatureContent } from "@/card-render/olai/lib/emailSignatureLayouts";

export const PANA_OLAI_LOGO = "/images/pana-olai-black.svg";
export const PANA_OLAI_LOGO_ON_DARK = "/images/pana-olai-white.svg";
export const PANA_OLAI_MARK = "/images/pana-olai-collapse.svg";

/** Designed default shown on every template thumbnail. The editor still uses the user's card. */
export const SIGNATURE_GALLERY_SAMPLE: SignatureContent = {
  fullName: "Michael Smith",
  designation: "CEO & Co-Founder",
  companyName: "pana olai",
  phone: "(555) 183-9572",
  email: "hello@panaolai.com",
  websiteLabel: "panaolai.com",
  websiteHref: "https://panaolai.com",
  address: "San Francisco 94105, California",
  tagline: "Building meaningful connections through innovation, empowering teams to grow and achieve more.",
  tagline2: "@mikesmith",
  logoUrl: PANA_OLAI_LOGO,
  photoUrl: "",
  cardUrl: "https://example.com/bc/demo",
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
  if (!logoUrl || logoUrl === PANA_OLAI_LOGO) return PANA_OLAI_LOGO_ON_DARK;
  return logoUrl;
}

/** Square mark for tiny badges, where the full wordmark cannot fit. */
export function signatureLogoMark(logoUrl: string) {
  if (
    !logoUrl ||
    logoUrl === PANA_OLAI_LOGO ||
    logoUrl === PANA_OLAI_LOGO_ON_DARK
  ) {
    return PANA_OLAI_MARK;
  }
  return logoUrl;
}
