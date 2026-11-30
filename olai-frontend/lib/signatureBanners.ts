export interface SignatureBannerCopy {
  headline: string;
  subline: string;
  detail: string;
  cta: string;
}

export type SignatureBannerField = keyof SignatureBannerCopy;

export interface SignatureBannerColors {
  background: string;
  accent: string;
}

export interface SignatureBannerPaint extends SignatureBannerColors {
  ink: string;
  muted: string;
  buttonInk: string;
  grid: string;
}

export interface SignatureBanner {
  id: string;
  name: string;
  height: number;
  background: string;
  accent: string;
  headline: string;
  subline: string;
  detail: string;
  cta: string;
  fields: SignatureBannerField[];
  labels: Partial<Record<SignatureBannerField, string>>;
}

export const SIGNATURE_BANNERS: SignatureBanner[] = [
  {
    id: "banner-routine",
    name: "Download routine",
    height: 86,
    background: "#0c1230",
    accent: "#8ee59a",
    headline: "Download Routine on your phone",
    subline: "Check out our website",
    detail: "",
    cta: "",
    fields: ["headline", "subline"],
    labels: { headline: "First line", subline: "Second line" },
  },
  {
    id: "banner-calendar",
    name: "Book a call",
    height: 68,
    background: "#070b24",
    accent: "#2f6bff",
    headline: "Book a call on my calendar",
    subline: "",
    detail: "",
    cta: "",
    fields: ["headline"],
    labels: { headline: "Line" },
  },
  {
    id: "banner-podcast",
    name: "Podcast",
    height: 108,
    background: "#161433",
    accent: "#e7e8f4",
    headline: "Go check our Podcast",
    subline: "Understand e-commerce trends",
    detail: "New episode each Monday",
    cta: "",
    fields: ["headline", "subline", "detail"],
    labels: { headline: "Title", subline: "Line 2", detail: "Line 3" },
  },
  {
    id: "banner-instagram",
    name: "Instagram",
    height: 80,
    background: "#24168a",
    accent: "#3a62ff",
    headline: "Follow the squad on Instagram",
    subline: "@globexrecords_off",
    detail: "",
    cta: "",
    fields: ["headline", "subline"],
    labels: { headline: "Title", subline: "Handle" },
  },
  {
    id: "banner-upgrade",
    name: "Get started",
    height: 104,
    background: "#14122a",
    accent: "#8b9cff",
    headline: "Ready to upgrade your game ?",
    subline: "It's free - No credit card required",
    detail: "",
    cta: "Get started",
    fields: ["headline", "subline", "cta"],
    labels: { headline: "Title", subline: "Subtitle", cta: "Button" },
  },
];

export function signatureBannerById(id?: string | null): SignatureBanner | null {
  if (!id) return null;
  return SIGNATURE_BANNERS.find((banner) => banner.id === id) || null;
}

export function signatureBannerCopy(
  banner: SignatureBanner,
  overrides?: Partial<SignatureBannerCopy> | null,
): SignatureBannerCopy {
  const pick = (value: string | undefined, fallback: string) => {
    const next = (value ?? "").trim();
    return next || fallback;
  };
  return {
    headline: pick(overrides?.headline, banner.headline),
    subline: pick(overrides?.subline, banner.subline),
    detail: pick(overrides?.detail, banner.detail),
    cta: pick(overrides?.cta, banner.cta),
  };
}

function hexChannels(value: string) {
  const h = value.replace("#", "");
  const n = parseInt(h.length === 6 ? h : "000000", 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function bannerInk(hex: string) {
  const { r, g, b } = hexChannels(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? "#14122a" : "#ffffff";
}

function mixHex(from: string, to: string, amount: number) {
  const A = hexChannels(from);
  const B = hexChannels(to);
  const channel = (start: number, end: number) =>
    Math.max(0, Math.min(255, Math.round(start + (end - start) * amount)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(A.r, B.r)}${channel(A.g, B.g)}${channel(A.b, B.b)}`;
}

function asHex(value: string | undefined, fallback: string) {
  const next = (value || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(next) ? next.toLowerCase() : fallback;
}

export function signatureBannerPaint(
  banner: SignatureBanner,
  overrides?: Partial<SignatureBannerColors> | null,
): SignatureBannerPaint {
  const background = asHex(overrides?.background, banner.background);
  const accent = asHex(overrides?.accent, banner.accent);
  const ink = bannerInk(background);
  return {
    background,
    accent,
    ink,
    muted: mixHex(ink, background, 0.32),
    buttonInk: bannerInk(accent),
    grid: mixHex(background, accent, 0.55),
  };
}
