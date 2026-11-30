/** Built-in + custom section types for the WYSIWYG landing editor. */

import { SECTION_STARTER_PROPS } from "./landing-section-starters";

export type LandingSectionItem = Record<string, unknown>;

export type LandingSection = {
  id: string;
  type: string;
  /** Public scroll target · use in navigation links (#anchor — no # stored) */
  anchor_id?: string;
  props: Record<string, unknown>;
};

export type LandingSchema = {
  version: number;
  branding: {
    favicon_url?: string;
    /** Optional site title for browser tab preview */
    site_title?: string;
  };
  theme?: {
    /** Primary accent hex e.g. #2563eb */
    accent_hex?: string;
    /** Heading font css stack hint */
    heading_font?: string;
    /** Body font */
    body_font?: string;
    /** Page outer background css color */
    page_bg?: string;
  };
  /** Default UTM params appended to /e/{event-id} share links */
  share_utm?: {
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_term?: string;
    utm_content?: string;
  };
  /** Search & social meta for published event landings */
  seo?: {
    meta_title?: string;
    meta_description?: string;
    og_image_url?: string;
    noindex?: boolean;
  };
  sections: LandingSection[];
};

export const SECTION_LABELS: Record<string, string> = {
  site_navigation: "Navigation",
  site_footer: "Footer",
  hero: "Hero",
  cta_banner: "CTA banner",
  trusted_by: "Trusted by",
  why_meet_us: "Why meet us",
  team: "Team",
  speakers: "Speakers",
  schedule: "Event schedule",
  booth: "Booth",
  giveaways: "Giveaways",
  resources: "Resources",
  testimonials: "Testimonials",
  faq: "FAQ",
  book_demo: "Book a demo",
  meeting_booking: "Meeting booking",
  metrics_footer: "Metrics",
  contact: "Contact us",
  tickets: "Tickets",
  exhibitors: "Exhibitor booths",
  // Legacy
  details: "Event details",
  stats: "Stats bar",
  about: "About / welcome",
  registration: "Registration form",
  attendees: "Who’s coming",
  share: "Share & QR",
  text: "Rich text",
  media_text: "Media & text",
  media_text_list: "Media & text · list",
  list: "Icon list",
  embed: "Embed",
  venue: "Venue & map",
};

/** Default props persisted with new sections; inspector reads/writes these keys. */
export const DEFAULT_PROPS: Record<string, Record<string, unknown>> = SECTION_STARTER_PROPS;

export type PaletteGroup = { title: string; description?: string; types: string[] };

export const LEGACY_PALETTE_GROUP_TITLE = "Legacy / advanced";

export const PALETTE_GROUPS: PaletteGroup[] = [
  {
    title: "Chrome",
    description: "Top bar that frames the page.",
    types: ["site_navigation"],
  },
  {
    title: "Hero & CTA",
    types: ["hero", "cta_banner"],
  },
  {
    title: "Social proof",
    types: ["trusted_by", "testimonials", "why_meet_us", "team"],
  },
  {
    title: "Event content",
    types: ["speakers", "schedule", "booth", "giveaways", "resources", "venue"],
  },
  {
    title: "Conversion",
    types: ["tickets", "exhibitors", "book_demo", "contact", "metrics_footer"],
  },
  {
    title: "Support",
    types: ["faq"],
  },
  {
    title: "Footer",
    description: "Closes the page. Always stays at the bottom.",
    types: ["site_footer"],
  },
  {
    title: LEGACY_PALETTE_GROUP_TITLE,
    description: "Older blocks — still supported on existing pages.",
    types: [
      "details",
      "stats",
      "about",
      "registration",
      "attendees",
      "share",
      "text",
      "media_text",
      "media_text_list",
      "list",
      "embed",
    ],
  },
];

export function sectionLabel(type: string): string {
  return SECTION_LABELS[type] ?? type;
}

/** HTML id-safe (must not start with a digit). Suffixes with section id so duplicates never collide. */
export function sectionDomId(anchorId: string | undefined, fallbackUuid: string): string {
  const idSuffix = fallbackUuid.replace(/-/g, "").slice(0, 8);
  const raw = String(anchorId || "").trim() || `sec-${idSuffix}`;
  const cleaned = raw.replace(/^[^a-zA-Z]+/, "").replace(/[^a-zA-Z0-9-_]/g, "-");
  const base = cleaned ? `blk-${cleaned}` : `blk-${idSuffix}`;
  return `${base}-${idSuffix}`;
}

export function normalizeLandingAnchor(
  anchorId: unknown,
  section?: Pick<LandingSection, "id" | "type">,
): string {
  const raw = String(anchorId ?? "")
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, "-")
    .toLowerCase();
  const alnum = raw.replace(/[^a-z0-9-_]/g, "");
  if (alnum) return alnum;
  if (section?.type && section?.id) {
    const idPart = String(section.id).replace(/-/g, "").slice(0, 12);
    return `${section.type}-${idPart}`;
  }
  return "";
}

export function findLandingSectionForAnchor(
  sections: LandingSection[],
  anchorId: string,
): LandingSection | undefined {
  const needle = String(anchorId || "")
    .trim()
    .replace(/^#+/, "")
    .toLowerCase();
  if (!needle) return undefined;

  return sections.find((section) => {
    const normalized = normalizeLandingAnchor(section.anchor_id, section);
    if (normalized === needle) return true;
    if (String(section.type || "").toLowerCase() === needle) return true;
    return (
      String(section.anchor_id || "")
        .trim()
        .replace(/^#+/, "")
        .toLowerCase() === needle
    );
  });
}

export type PreviewLayout = "mobile" | "tablet" | "desktop";

/** When true, the block stays in the editor but is omitted on the live page. */
export function isSectionHidden(section: Pick<LandingSection, "props">): boolean {
  return section.props?.hidden === true;
}

/** Deep-merge defaults so older saved schemas gain new inspector fields. */
export function mergeSectionProps(type: string, props: Record<string, unknown> | undefined) {
  const base = DEFAULT_PROPS[type];
  if (!base) return { ...(props || {}) };
  return { ...JSON.parse(JSON.stringify(base)), ...(props || {}) };
}
