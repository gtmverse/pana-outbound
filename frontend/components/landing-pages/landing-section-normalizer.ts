import type { LandingSection } from "./landing-section-registry";
import {
  getBlockDef,
  layoutChangePatch,
  resolveLayoutId,
} from "./block-catalog";
import { isSplitHeroLayout } from "./landing-hero-helpers";

/** Map legacy hero variant (+ align) to catalog layout id. */
function inferHeroLayout(props: Record<string, unknown>): string {
  const variant = String(props.variant ?? "gradient");
  const align = String(props.contentAlign ?? "left");
  if (variant === "image") return "full_bleed_image";
  if (variant === "solid") return "minimal_headline";
  if (align === "center") return "centered_gradient";
  return "split_image_right";
}

/** Map legacy nav props to catalog layout id. */
function inferNavLayout(props: Record<string, unknown>): string {
  // Legacy pages used overlap_next to mean over-hero.
  if (props.overlap_next === true) return "transparent_over_hero";
  return "logo_left_menu_right";
}

const RETIRED_LAYOUTS: Record<string, Record<string, string>> = {
  why_meet_us: {
    audience_row: "icon_grid",
    experience_panels: "icon_grid",
    session_about: "two_column",
    problem_grid: "icon_grid",
    solution_features: "icon_grid",
    community_stats: "stats_plus_copy",
    awards_grid: "icon_grid",
    topic_checklist: "icon_grid",
    benefits_panel: "two_column",
    learn_cards: "icon_grid",
    impact_stats: "stats_plus_copy",
    benefit_cards_row: "icon_grid",
  },
  book_demo: {
    rsvp_panel: "form_card",
    invitation_request: "form_card",
  },
  hero: {
    booth_traffic: "meeting_accelerator",
    speaker_spotlight: "split_image_right",
    product_launch_hub: "split_image_right",
    giveaway_focused: "split_image_right",
    conference_summit: "split_image_right",
    workshop_training: "split_image_right",
    community_meetup: "split_image_right",
    executive_dinner: "full_bleed_image",
    saas_conference: "full_bleed_image",
    minimal_headline: "centered_gradient",
  },
  speakers: {
    speaker_profile: "card_grid",
    trainer_profile: "card_grid",
  },
  trusted_by: {
    sponsor_grid: "logo_grid",
    sponsor_tiers: "logo_grid",
  },
  resources: {
    past_highlights: "featured_resource",
    recognition_past_split: "featured_resource",
    meetup_highlights: "featured_resource",
  },
  testimonials: {
    community_love: "single_quote",
  },
  cta_banner: {
    limited_seats_band: "full_width_band",
  },
  venue: {
    conference_venue_card: "details_with_photo",
  },
};

function inferLayoutFromLegacy(type: string, props: Record<string, unknown>): string {
  if (type === "hero") return inferHeroLayout(props);
  if (type === "site_navigation") return inferNavLayout(props);
  const def = getBlockDef(type);
  return def?.fallbackLayout ?? "";
}

function publicLayoutId(type: string, layoutId: string): string {
  return RETIRED_LAYOUTS[type]?.[layoutId] || layoutId;
}

/**
 * Normalize a single section: resolve layout id, merge layout defaults.
 * Call once when loading schema in editor or public page.
 */
export function normaliseSection(section: LandingSection): LandingSection {
  const type = section.type === "registration" ? "book_demo" : section.type;
  const props = { ...(section.props || {}) };
  if (section.type === "registration") {
    props.layout = "form_card";
  }

  const def = getBlockDef(type);

  if (!def) {
    return { ...section, type, props };
  }

  let layoutId = publicLayoutId(type, String(props.layout ?? "").trim());
  if (!layoutId || !def.layouts.some((l) => l.id === layoutId)) {
    layoutId = inferLayoutFromLegacy(type, props) || def.fallbackLayout;
  }
  layoutId = publicLayoutId(type, layoutId);

  const resolved = resolveLayoutId(type, { ...props, layout: layoutId });
  const layoutPatch = layoutChangePatch(type, resolved);

  // Layout defaults fill gaps only — never overwrite saved style/content props.
  const nextProps: Record<string, unknown> = {
    ...layoutPatch,
    ...props,
    layout: resolved,
  };
  if (type === "hero" && isSplitHeroLayout(resolved) && nextProps.sideImageUrl == null) {
    nextProps.sideImageUrl = nextProps.backgroundImageUrl ?? "";
  }

  return {
    ...section,
    type,
    props: nextProps,
  };
}

export function normaliseSections(sections: LandingSection[]): LandingSection[] {
  return sections.map(normaliseSection);
}
