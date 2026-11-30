// Vendored from olai-frontend/lib/emailSignatureLayouts.ts by scripts/sync-card-render.sh — do not edit here.
import type { BusinessCard } from "@/card-render/olai/components/business-cards/types";
import {
  BRIX_SIGNATURE_LAYOUTS,
  HTML_01_LAYOUT_ID,
  brixLayoutById,
  resolveBrixLayoutId,
  type SignatureStyle,
} from "@/card-render/olai/lib/brixSignatureCatalog";

export type { SignatureStyle };

export interface SignatureLayout {
  id: string;
  name: string;
  style: SignatureStyle;
  hasLogo: boolean;
  height: number;
  swatches: string[];
}

export const EMAIL_SIGNATURE_LAYOUTS: SignatureLayout[] = BRIX_SIGNATURE_LAYOUTS.map(
  (row) => ({
    id: row.id,
    name: row.name,
    style: row.style,
    hasLogo: row.hasLogo,
    height: row.height,
    swatches: row.swatches,
  }),
);

export const SIGNATURE_ART_WIDTH = 560;

export const DEFAULT_SIGNATURE_LAYOUT_ID = HTML_01_LAYOUT_ID;

export function signatureLayoutById(id?: string | null): SignatureLayout | null {
  const brix = brixLayoutById(id);
  if (!brix) return null;
  return {
    id: brix.id,
    name: brix.name,
    style: brix.style,
    hasLogo: brix.hasLogo,
    height: brix.height,
    swatches: brix.swatches,
  };
}

export { resolveBrixLayoutId, brixLayoutById };

export interface SignatureContent {
  fullName: string;
  designation: string;
  companyName: string;
  phone: string;
  email: string;
  websiteLabel: string;
  websiteHref: string;
  address: string;
  tagline: string;
  tagline2: string;
  logoUrl: string;
  photoUrl: string;
  cardUrl: string;
  qrUrl: string;
  socials: {
    instagram: string;
    x: string;
    facebook: string;
    linkedin: string;
  };
}

function websiteLabel(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

function ensureHref(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function signatureSocialUrl(
  raw: string,
  network: "instagram" | "x" | "facebook" | "linkedin",
): string {
  return socialHrefFromRaw(raw, network);
}

function socialHrefFromRaw(
  raw: string,
  network: "instagram" | "x" | "facebook" | "linkedin",
): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.includes(".") || trimmed.includes("/")) {
    return `https://${trimmed.replace(/^\/\//, "")}`;
  }
  const handle = trimmed.replace(/^@/, "");
  if (network === "instagram") return `https://instagram.com/${handle}`;
  if (network === "x") return `https://x.com/${handle}`;
  if (network === "facebook") return `https://facebook.com/${handle}`;
  return `https://www.linkedin.com/in/${handle}`;
}

function socialUrl(
  card: BusinessCard | null,
  types: string[],
  network: "instagram" | "x" | "facebook" | "linkedin",
): string {
  const links = card?.social_links || [];
  for (const type of types) {
    const row = links.find((item) => String(item.type || "").toLowerCase() === type);
    const url = row?.url?.trim() || "";
    if (url) return socialHrefFromRaw(url, network);
  }
  return "";
}

export function signatureContentFromCard(
  card: BusinessCard | null,
  options: { cardUrl?: string; emailFallback?: string } = {},
): SignatureContent {
  const cardUrl = options.cardUrl?.trim() || "";
  const website = card?.website?.trim() || "";
  const href = ensureHref(website) || cardUrl;
  const phoneCode = card?.phone_country_code?.trim() || "";
  const phoneNumber = card?.phone_number?.trim() || "";
  const phone =
    phoneNumber && phoneCode
      ? `${phoneCode} ${phoneNumber}`.trim()
      : phoneNumber || phoneCode;

  return {
    fullName: card?.full_name?.trim() || "Your name",
    designation: card?.designation?.trim() || "",
    companyName: card?.company_name?.trim() || "",
    phone,
    email: card?.work_email?.trim() || options.emailFallback?.trim() || "",
    websiteLabel: website ? websiteLabel(website) : "",
    websiteHref: href,
    address: card?.address?.trim() || "",
    tagline: "",
    tagline2: "",
    logoUrl: card?.company_logo?.trim() || "",
    photoUrl: card?.card_avatar_url?.trim() || "",
    cardUrl,
    qrUrl: "",
    socials: {
      instagram: socialUrl(card, ["instagram"], "instagram"),
      x: socialUrl(card, ["twitter", "x"], "x"),
      facebook: socialUrl(card, ["facebook"], "facebook"),
      linkedin: socialUrl(card, ["linkedin"], "linkedin"),
    },
  };
}
