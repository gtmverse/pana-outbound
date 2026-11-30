import { buildFullSignatureHtml } from "@/lib/emailSignatureHtml";
import {
  resolveBrixLayoutId,
  signatureSocialUrl,
  type SignatureContent,
} from "@/lib/emailSignatureLayouts";
import { signatureBannerById } from "@/lib/signatureBanners";
import { signatureColors } from "@/lib/signaturePalettes";
import type { StoredSignatureDesign } from "@/lib/signatureStorage";

/** Card details with the saved design's own extras (tagline, socials…) laid over them. */
export function signatureContentForDesign(
  base: SignatureContent,
  design: StoredSignatureDesign,
): SignatureContent {
  return {
    ...base,
    tagline: design.tagline ?? base.tagline,
    tagline2: design.tagline2 ?? base.tagline2,
    companyName: design.companyName ?? base.companyName,
    address: design.address ?? base.address,
    qrUrl: design.qrUrl || base.qrUrl,
    socials: {
      instagram: design.instagram
        ? signatureSocialUrl(design.instagram, "instagram")
        : base.socials.instagram,
      x: design.x ? signatureSocialUrl(design.x, "x") : base.socials.x,
      facebook: design.facebook
        ? signatureSocialUrl(design.facebook, "facebook")
        : base.socials.facebook,
      linkedin: design.linkedin
        ? signatureSocialUrl(design.linkedin, "linkedin")
        : base.socials.linkedin,
    },
  };
}

export function signatureDesignView(design: StoredSignatureDesign) {
  const palette = signatureColors(design.paletteId, design.paletteColors);
  const banner = signatureBannerById(design.bannerId);
  return {
    palette,
    banner,
    bannerColors: banner
      ? {
          background: design.bannerBackground || banner.background,
          accent: design.bannerAccent || banner.accent,
        }
      : null,
  };
}

/** The email-ready HTML for a saved signature — the same HTML "Copy" produces. */
export function buildStoredSignatureHtml(
  design: StoredSignatureDesign,
  base: SignatureContent,
): string {
  const view = signatureDesignView(design);
  return buildFullSignatureHtml({
    layoutId: resolveBrixLayoutId(design.layoutId),
    content: signatureContentForDesign(base, design),
    paletteId: design.paletteId,
    palette: view.palette,
    bannerId: design.bannerId,
    bannerHeadline: design.inlineBannerHeadline,
    bannerSubline: design.inlineBannerSubline,
    bannerDetail: design.inlineBannerDetail,
    bannerCta: design.inlineBannerCta,
    bannerLink: design.inlineBannerLink,
    bannerColors: view.bannerColors,
  });
}
