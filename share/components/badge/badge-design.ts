/**
 * Attendee badge design: presets, defaults and the resolved tokens EventBadge paints with.
 * The backend stores the same shape on Event.badge_design (apps/events/services/badge_design.py).
 * Keep this file identical in frontend/ and share/.
 */
import { googleFontsStylesheetHref, landingFontById, landingFontStack } from "@/components/landing-pages/landing-google-fonts";

export type BadgePreset = "ticket" | "minimal" | "midnight" | "bold";
export type BadgeHeaderStyle = "pattern" | "solid" | "image";
export type BadgeShowKey =
  | "lanyard"
  | "logo"
  | "dates"
  | "venue"
  | "company"
  | "job_title"
  | "seal"
  | "cover_image"
  | "effects";

export type BadgeDesign = {
  version?: number;
  preset?: BadgePreset;
  accent?: string;
  header?: { style?: BadgeHeaderStyle; color?: string; ink?: string; image_url?: string };
  body?: { color?: string; ink?: string };
  fonts?: { heading?: string; name?: string };
  texts?: { organizer?: string; admit?: string; scan?: string };
  roles?: Partial<Record<string, { label?: string; color?: string }>>;
  show?: Partial<Record<BadgeShowKey, boolean>>;
  /** Default paper size when staff print badges at check-in. */
  print?: { size?: BadgePrintSizeId };
};

export type BadgePrintSizeId = "3x4" | "4x3" | "4x6" | "a6" | "cr80";

export type BadgePrintSize = {
  id: BadgePrintSizeId;
  label: string;
  hint: string;
  /** CSS page size. */
  width: string;
  height: string;
  /** Size in CSS pixels (96 per inch), for on-screen previews. */
  widthPx: number;
  heightPx: number;
  landscape: boolean;
};

const MM = 96 / 25.4;

export const BADGE_PRINT_SIZES: ReadonlyArray<BadgePrintSize> = [
  { id: "3x4", label: "3 × 4 in", hint: "Standard badge holder, portrait", width: "3in", height: "4in", widthPx: 288, heightPx: 384, landscape: false },
  { id: "4x3", label: "4 × 3 in", hint: "Badge holder, landscape", width: "4in", height: "3in", widthPx: 384, heightPx: 288, landscape: true },
  { id: "4x6", label: "4 × 6 in", hint: "Large lanyard badge or thermal label", width: "4in", height: "6in", widthPx: 384, heightPx: 576, landscape: false },
  { id: "a6", label: "A6", hint: "105 × 148 mm", width: "105mm", height: "148mm", widthPx: Math.round(105 * MM), heightPx: Math.round(148 * MM), landscape: false },
  { id: "cr80", label: "ID card (CR80)", hint: "54 × 86 mm PVC card", width: "54mm", height: "85.6mm", widthPx: Math.round(54 * MM), heightPx: Math.round(85.6 * MM), landscape: false },
];

export const DEFAULT_PRINT_SIZE: BadgePrintSizeId = "3x4";

export function badgePrintSize(id: string | null | undefined): BadgePrintSize {
  return BADGE_PRINT_SIZES.find((s) => s.id === id) ?? BADGE_PRINT_SIZES[0];
}

export const BADGE_PRESETS: ReadonlyArray<{ id: BadgePreset; label: string; description: string }> = [
  { id: "ticket", label: "Ticket", description: "Engraved header in your colour, lanyard and holo seal." },
  { id: "minimal", label: "Minimal", description: "Clean white card with a slim colour accent." },
  { id: "midnight", label: "Midnight", description: "Dark card with glowing colour details." },
  { id: "bold", label: "Bold", description: "Solid colour header over a tinted body." },
];

export const BADGE_ROLES: ReadonlyArray<{ id: string; label: string }> = [
  { id: "attendee", label: "Attendee" },
  { id: "speaker", label: "Speaker" },
  { id: "vip", label: "VIP" },
  { id: "sponsor", label: "Sponsor" },
  { id: "exhibitor", label: "Exhibitor" },
  { id: "staff", label: "Staff" },
  { id: "press", label: "Press" },
  { id: "guest", label: "Guest" },
];

export const BADGE_SHOW_OPTIONS: ReadonlyArray<{ id: BadgeShowKey; label: string }> = [
  { id: "logo", label: "Organiser logo" },
  { id: "dates", label: "Event dates" },
  { id: "venue", label: "Venue" },
  { id: "company", label: "Company" },
  { id: "job_title", label: "Job title" },
  { id: "lanyard", label: "Lanyard" },
  { id: "seal", label: "Holographic seal" },
  { id: "cover_image", label: "Event cover photo in header" },
  { id: "effects", label: "Animations & foil shine" },
];

export const BADGE_TEXT_DEFAULTS = { admit: "Admit one", scan: "Scan at entry" };

const FALLBACK_ACCENT = "#4f46e5";

// Role band colours: each role reads at a glance from across a room.
const ROLE_BANDS: Record<string, { bg: string; ink: string; sheen?: boolean }> = {
  speaker: { bg: "linear-gradient(100deg,#d97706,#fbbf24 50%,#d97706)", ink: "#1c1917" },
  vip: { bg: "linear-gradient(100deg,#a16207,#eab308 25%,#fef08a 50%,#eab308 75%,#a16207)", ink: "#1c1917", sheen: true },
  sponsor: { bg: "linear-gradient(100deg,#047857,#10b981 50%,#047857)", ink: "#ffffff" },
  exhibitor: { bg: "linear-gradient(100deg,#0e7490,#22d3ee 50%,#0e7490)", ink: "#083344" },
  staff: { bg: "linear-gradient(100deg,#b91c1c,#ef4444 50%,#b91c1c)", ink: "#ffffff" },
  press: { bg: "linear-gradient(100deg,#6d28d9,#a78bfa 50%,#6d28d9)", ink: "#ffffff" },
  guest: { bg: "linear-gradient(100deg,#1e293b,#475569 50%,#1e293b)", ink: "#ffffff" },
};

export function isHex(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two hex colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function mix(hex: string, target: number, amount: number): string {
  const to = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(c + (target - c) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${to(1)}${to(3)}${to(5)}`;
}

function inkOn(bg: string): string {
  return luminance(bg) > 0.45 ? "#18181b" : "#ffffff";
}

function subInkOn(bg: string): string {
  return luminance(bg) > 0.45 ? "rgba(24,24,27,.72)" : "rgba(255,255,255,.8)";
}

type PresetTokens = {
  headerStyle: BadgeHeaderStyle;
  headerColor: (accent: string) => string;
  bodyColor: (accent: string) => string;
  show: Record<BadgeShowKey, boolean>;
};

const ALL_ON: Record<BadgeShowKey, boolean> = {
  lanyard: true,
  logo: true,
  dates: true,
  venue: true,
  company: true,
  job_title: true,
  seal: true,
  cover_image: true,
  effects: true,
};

const PRESET_TOKENS: Record<BadgePreset, PresetTokens> = {
  ticket: {
    headerStyle: "pattern",
    headerColor: (a) => a,
    bodyColor: () => "#ffffff",
    show: ALL_ON,
  },
  minimal: {
    headerStyle: "solid",
    headerColor: () => "#ffffff",
    bodyColor: () => "#ffffff",
    show: { ...ALL_ON, lanyard: false, seal: false, cover_image: false, effects: false },
  },
  midnight: {
    headerStyle: "pattern",
    headerColor: (a) => mix(a, 0, 0.72),
    bodyColor: () => "#0c0c12",
    show: { ...ALL_ON, cover_image: false },
  },
  bold: {
    headerStyle: "solid",
    headerColor: (a) => a,
    bodyColor: (a) => mix(a, 255, 0.9),
    show: { ...ALL_ON, seal: false, cover_image: false },
  },
};

export type ResolvedBadge = {
  preset: BadgePreset;
  accent: string;
  headerStyle: BadgeHeaderStyle;
  headerColor: string;
  headerInk: string;
  headerSub: string;
  headerImage: string;
  bodyColor: string;
  bodyInk: string;
  bodySub: string;
  bodyMuted: string;
  bodyDark: boolean;
  /** Accent mark in the body (name dash, QR corners): stays visible on the body colour. */
  bodyAccent: string;
  fontHeading: string;
  fontName: string;
  fontsHref: string | null;
  texts: { organizer: string; admit: string; scan: string };
  show: Record<BadgeShowKey, boolean>;
  role: (roleKey: string, fallbackLabel: string) => { bg: string; ink: string; label: string; sheen: boolean };
};

type PassLike = {
  event?: { accent_hex?: string; organizer_name?: string; name?: string; cover_image?: string; badge_design?: BadgeDesign } | null;
};

/** The badge's main colour: the design's accent, else the event page accent. */
export function badgeAccentFor(pass: PassLike | null | undefined, design?: BadgeDesign | null): string {
  const d = design ?? pass?.event?.badge_design;
  if (isHex(d?.accent)) return d!.accent!;
  const accent = pass?.event?.accent_hex;
  return isHex(accent) ? accent : FALLBACK_ACCENT;
}

export function resolveBadgeDesign(pass: PassLike | null | undefined, override?: BadgeDesign | null): ResolvedBadge {
  const design: BadgeDesign = override ?? pass?.event?.badge_design ?? {};
  const preset: BadgePreset =
    design.preset && design.preset in PRESET_TOKENS ? design.preset : "ticket";
  const tokens = PRESET_TOKENS[preset];
  const accent = badgeAccentFor(pass, design);

  const headerStyle = design.header?.style || tokens.headerStyle;
  const headerColor = isHex(design.header?.color) ? design.header!.color! : tokens.headerColor(accent);
  // Photo headers get a dark scrim, so their default type is white.
  const headerInk = isHex(design.header?.ink)
    ? design.header!.ink!
    : headerStyle === "image"
      ? "#ffffff"
      : inkOn(headerColor);
  const headerSub = isHex(design.header?.ink)
    ? `${design.header!.ink!}cc`
    : headerStyle === "image"
      ? "rgba(255,255,255,.85)"
      : subInkOn(headerColor);

  const show = { ...tokens.show, ...(design.show ?? {}) };
  const cover = String(pass?.event?.cover_image || "");
  const headerImage =
    headerStyle === "image"
      ? String(design.header?.image_url || "") || cover
      : headerStyle === "pattern" && show.cover_image
        ? cover
        : "";

  const bodyColor = isHex(design.body?.color) ? design.body!.color! : tokens.bodyColor(accent);
  const bodyDark = luminance(bodyColor) < 0.3;
  const bodyInk = isHex(design.body?.ink) ? design.body!.ink! : bodyDark ? "#fafafa" : "#09090b";
  const bodySub = isHex(design.body?.ink) ? `${design.body!.ink!}b3` : bodyDark ? "rgba(250,250,250,.65)" : "#71717a";
  const bodyMuted = isHex(design.body?.ink) ? `${design.body!.ink!}80` : bodyDark ? "rgba(250,250,250,.45)" : "#a1a1aa";
  const bodyAccent = contrastRatio(accent, bodyColor) >= 2 ? accent : bodyDark ? "#fafafa" : "#18181b";

  const headingId = String(design.fonts?.heading || "");
  const nameId = String(design.fonts?.name || "");
  const families = [headingId, nameId].filter((id, i, all) => id && landingFontById(id) && all.indexOf(id) === i);

  const organizerDefault = pass?.event?.organizer_name || "";
  const texts = {
    organizer: (design.texts?.organizer ?? "").trim() || organizerDefault || "Official event pass",
    admit: (design.texts?.admit ?? "").trim() || BADGE_TEXT_DEFAULTS.admit,
    scan: (design.texts?.scan ?? "").trim() || BADGE_TEXT_DEFAULTS.scan,
  };

  const lightAccent = luminance(accent) > 0.45;
  const role = (roleKey: string, fallbackLabel: string) => {
    const key = (roleKey || "attendee").toLowerCase();
    const custom = design.roles?.[key];
    const label = (custom?.label || fallbackLabel || "Attendee").toUpperCase();
    if (isHex(custom?.color)) {
      const c = custom!.color!;
      const light = luminance(c) > 0.45;
      return {
        bg: `linear-gradient(100deg, ${mix(c, 0, 0.18)}, ${light ? mix(c, 0, 0.05) : mix(c, 255, 0.18)} 50%, ${mix(c, 0, 0.18)})`,
        ink: light ? "#18181b" : "#ffffff",
        label,
        sheen: false,
      };
    }
    const band = ROLE_BANDS[key];
    if (band) return { ...band, label, sheen: Boolean(band.sheen) };
    return {
      bg: `linear-gradient(100deg, ${mix(accent, 0, 0.25)}, ${lightAccent ? mix(accent, 0, 0.1) : mix(accent, 255, 0.18)} 50%, ${mix(accent, 0, 0.25)})`,
      ink: lightAccent ? "#18181b" : "#ffffff",
      label,
      sheen: false,
    };
  };

  return {
    preset,
    accent,
    headerStyle,
    headerColor,
    headerInk,
    headerSub,
    headerImage,
    bodyColor,
    bodyInk,
    bodySub,
    bodyMuted,
    bodyDark,
    bodyAccent,
    fontHeading: landingFontStack(headingId),
    fontName: landingFontStack(nameId),
    fontsHref: googleFontsStylesheetHref(families),
    texts,
    show,
    role,
  };
}

/** Readability warnings for the editor (header and body text vs their backgrounds). */
export function badgeContrastWarnings(r: ResolvedBadge): string[] {
  const out: string[] = [];
  // Ink is a hex colour or a translucent white/black; compare its solid version.
  const solidInk = (v: string): string => {
    if (/^#[0-9a-fA-F]{6}$/.test(v)) return v;
    if (/^#[0-9a-fA-F]{8}$/.test(v)) return v.slice(0, 7);
    return /^rgba\((250|255)/.test(v) ? "#ffffff" : "#18181b";
  };
  if (r.headerStyle !== "image" && contrastRatio(solidInk(r.headerInk), r.headerColor) < 3) {
    out.push("Header text is hard to read on the header colour.");
  }
  if (contrastRatio(solidInk(r.bodyInk), r.bodyColor) < 4.5) {
    out.push("The attendee's name is hard to read on the body colour.");
  }
  return out;
}
