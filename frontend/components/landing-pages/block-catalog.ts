/**
 * Single source of truth for landing block types and layout presets.
 */

export type MobileCollapse = "stack" | "hide_secondary" | "full_width";

export type BlockLayoutDef = {
  id: string;
  label: string;
  description: string;
  thumbnail?: string;
  defaultProps?: Record<string, unknown>;
  hiddenProps?: string[];
  mobileCollapse?: MobileCollapse;
  /** Omit from the layout picker (legacy / template-only). Canvas still renders it. */
  layoutPickerHidden?: boolean;
};

export type BlockTypeDef = {
  type: string;
  label: string;
  fallbackLayout: string;
  layouts: BlockLayoutDef[];
  maxPerPage?: number;
};

const thumb = (type: string, layoutId: string) =>
  `/landing-layouts/${type}-${layoutId}.svg`;

function layouts(
  type: string,
  items: Omit<BlockLayoutDef, "thumbnail">[],
): BlockLayoutDef[] {
  return items.map((item) => ({
    ...item,
    thumbnail: thumb(type, item.id),
  }));
}

export const BLOCK_CATALOG: Record<string, BlockTypeDef> = {
  site_navigation: {
    type: "site_navigation",
    label: "Navigation",
    fallbackLayout: "logo_left_menu_right",
    maxPerPage: 1,
    layouts: layouts("site_navigation", [
      {
        id: "logo_left_menu_right",
        label: "Classic",
        description: "Logo left, links centred, button right.",
        mobileCollapse: "full_width",
        defaultProps: {},
      },
      {
        id: "transparent_over_hero",
        label: "Over hero",
        description: "Glass bar over the hero.",
        defaultProps: {
          variant: "dark",
        },
        mobileCollapse: "full_width",
      },
      {
        id: "floating_capsule",
        label: "Capsule",
        description: "Floating rounded pill that sits off the page edge.",
        mobileCollapse: "full_width",
        defaultProps: {},
      },
      {
        id: "logo_left_links_right",
        label: "Left logo",
        description: "Logo left, links and button grouped on the right.",
        mobileCollapse: "full_width",
        defaultProps: {},
      },
      {
        id: "logo_centered",
        label: "Centred logo",
        description: "Links either side of a centred logo.",
        mobileCollapse: "full_width",
        defaultProps: {},
      },
      {
        id: "stacked_centered",
        label: "Stacked",
        description: "Logo on top, links in a row underneath.",
        mobileCollapse: "full_width",
        defaultProps: {},
      },
      {
        id: "plain_minimal",
        label: "Plain",
        description: "No bar, just type on the page.",
        mobileCollapse: "full_width",
        defaultProps: { variant: "light" },
      },
    ]),
  },
  hero: {
    type: "hero",
    label: "Hero",
    fallbackLayout: "centered_gradient",
    layouts: layouts("hero", [
      {
        id: "centered_gradient",
        label: "Centered",
        description: "Headline and CTAs in the center.",
        mobileCollapse: "full_width",
      },
      {
        id: "split_image_right",
        label: "Split",
        description: "Copy left, image right.",
        hiddenProps: [],
        mobileCollapse: "stack",
      },
      {
        id: "full_bleed_image",
        label: "Full bleed",
        description: "Photo background with text overlay.",
        mobileCollapse: "full_width",
      },
      {
        id: "aurora_spotlight",
        label: "Aurora",
        description: "Dark stage with drifting colour light and a glass bar of event facts.",
        hiddenProps: ["contentAlign"],
        mobileCollapse: "full_width",
        defaultProps: {
          variant: "solid",
          solidColor: "#07060d",
          contentAlign: "center",
          minHeight: "large",
        },
      },
      {
        id: "editorial_split",
        label: "Editorial",
        description: "Magazine-style headline beside a framed photo and date card.",
        hiddenProps: ["contentAlign"],
        mobileCollapse: "stack",
        defaultProps: {
          variant: "solid",
          solidColor: "#faf7f2",
          contentAlign: "left",
          minHeight: "large",
        },
      },
      {
        id: "bento_showcase",
        label: "Bento",
        description: "Headline over a grid of photo, date, countdown and venue tiles.",
        hiddenProps: ["contentAlign", "minHeight"],
        mobileCollapse: "stack",
        defaultProps: {
          variant: "solid",
          solidColor: "#f4f4f6",
          contentAlign: "left",
        },
      },
      {
        id: "meeting_accelerator",
        label: "Booth",
        description: "Split layout with a dark booth-ready default.",
        mobileCollapse: "stack",
        defaultProps: {
          variant: "solid",
          solidColor: "#000D21",
          contentAlign: "left",
          minHeight: "large",
        },
      },
      // Template-only layouts — stay available if already selected, hidden from picker.
      {
        id: "minimal_headline",
        label: "Minimal headline",
        description: "Large headline on a solid background.",
        hiddenProps: ["backgroundImageUrl", "overlayOpacity", "gradientFrom", "gradientVia", "gradientTo"],
        mobileCollapse: "full_width",
        layoutPickerHidden: true,
      },
      {
        id: "booth_traffic",
        label: "Booth traffic hero",
        description: "Forest-green split hero for expo booth landing pages.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo"],
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "solid",
          solidColor: "#0A1A1A",
          contentAlign: "left",
          minHeight: "large",
        },
      },
      {
        id: "speaker_spotlight",
        label: "Speaker spotlight hero",
        description: "Light split hero with session details and speaker headshot.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo", "secondaryCtaText"],
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "solid",
          solidColor: "#F3EFFF",
          contentAlign: "left",
          minHeight: "large",
          showBadge: true,
          badgeText: "Speaking at",
        },
      },
      {
        id: "product_launch_hub",
        label: "Product launch hero",
        description: "Cream split hero with orange badge, dual CTAs, and product mockup.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo"],
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "solid",
          solidColor: "#FBF9F7",
          contentAlign: "left",
          minHeight: "large",
          showBadge: true,
          badgeText: "Launching at",
          primaryCtaAnchor: "schedule",
          secondaryCtaAnchor: "the-solution",
        },
      },
      {
        id: "giveaway_focused",
        label: "Giveaway hero",
        description: "Pink split hero with prize badge, dual CTAs, and product imagery.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo"],
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "solid",
          solidColor: "#FFF0F5",
          contentAlign: "left",
          minHeight: "large",
          showBadge: true,
          badgeText: "Win big at",
          primaryCtaAnchor: "book-demo",
          secondaryCtaAnchor: "booth",
        },
      },
      {
        id: "conference_summit",
        label: "Conference hero",
        description: "Dark split hero with event date, venue, and dual register CTAs.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo", "showBadge"],
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "solid",
          solidColor: "#0A0A12",
          contentAlign: "left",
          minHeight: "large",
          showBadge: false,
          primaryCtaAnchor: "registration",
          secondaryCtaAnchor: "schedule",
        },
      },
      {
        id: "executive_dinner",
        label: "Executive dinner hero",
        description: "Full-bleed dinner photo with green overlay, date, venue, and invite CTA.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo", "showBadge", "secondaryCtaText"],
        mobileCollapse: "full_width",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "image",
          contentAlign: "left",
          minHeight: "large",
          showBadge: false,
          overlayColor: "#0D2818",
          primaryCtaAnchor: "registration",
        },
      },
      {
        id: "workshop_training",
        label: "Workshop hero",
        description: "Light split hero with date, time, venue, dual CTAs, and illustration.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo", "showBadge"],
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "solid",
          solidColor: "#F0F7FF",
          contentAlign: "left",
          minHeight: "large",
          showBadge: false,
          primaryCtaAnchor: "registration",
          secondaryCtaAnchor: "resources",
        },
      },
      {
        id: "community_meetup",
        label: "Community meetup hero",
        description: "Peach split hero with event details, RSVP CTA, and networking photo.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo", "showBadge", "secondaryCtaText"],
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "solid",
          solidColor: "#FFF5F2",
          contentAlign: "left",
          minHeight: "large",
          showBadge: false,
          primaryCtaAnchor: "registration",
          secondaryCtaText: "",
        },
      },
      {
        id: "saas_conference",
        label: "SaaS conference hero",
        description: "Full-bleed photo hero with badge, dual CTAs, and bottom stats bar.",
        hiddenProps: ["gradientFrom", "gradientVia", "gradientTo"],
        mobileCollapse: "full_width",
        layoutPickerHidden: true,
        defaultProps: {
          variant: "image",
          contentAlign: "center",
          minHeight: "large",
          showBadge: true,
          badgeText: "India's largest SaaS community event",
          overlayColor: "#0A0618",
          primaryCtaAnchor: "registration",
          secondaryCtaAnchor: "schedule",
        },
      },
    ]),
  },
  site_footer: {
    type: "site_footer",
    label: "Footer",
    fallbackLayout: "columns",
    maxPerPage: 1,
    layouts: layouts("site_footer", [
      {
        id: "columns",
        label: "Columns",
        description: "Brand, links and event facts in columns, with a large wordmark.",
        mobileCollapse: "stack",
      },
      {
        id: "centered",
        label: "Centered",
        description: "Logo, links and socials stacked in the center.",
        mobileCollapse: "stack",
      },
      {
        id: "cta_band",
        label: "CTA + footer",
        description: "A final call to action card above a compact footer bar.",
        mobileCollapse: "stack",
      },
    ]),
  },
  trusted_by: {
    type: "trusted_by",
    label: "Trusted by",
    fallbackLayout: "logo_strip",
    layouts: layouts("trusted_by", [
      {
        id: "logo_strip",
        label: "Logo strip",
        description: "Even row of partner logos.",
        mobileCollapse: "stack",
      },
      {
        id: "logo_loop",
        label: "Logo loop",
        description: "Logos scroll in a continuous row.",
        mobileCollapse: "full_width",
      },
      {
        id: "logo_grid",
        label: "Logo grid",
        description: "Logos in a balanced card grid.",
        mobileCollapse: "stack",
      },
      {
        id: "quote_plus_logos",
        label: "Quote + logos",
        description: "Partner quote above the logo row.",
        mobileCollapse: "stack",
      },
      {
        id: "sponsor_grid",
        label: "Sponsor logo grid",
        description: "Wide logo grid for sponsor and partner logos.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
        },
      },
      {
        id: "sponsor_tiers",
        label: "Sponsor tiers",
        description: "Grouped platinum, gold, and community partner logo rows.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
        },
      },
    ]),
  },
  why_meet_us: {
    type: "why_meet_us",
    label: "Why meet us",
    fallbackLayout: "icon_grid",
    layouts: layouts("why_meet_us", [
      {
        id: "icon_grid",
        label: "Icon highlights",
        description: "Reasons to stop by, each with an icon.",
        mobileCollapse: "stack",
      },
      {
        id: "two_column",
        label: "Story + list",
        description: "Headline on the left, highlights on the right.",
        mobileCollapse: "stack",
      },
      {
        id: "how_to_win",
        label: "Numbered steps",
        description: "A short process visitors can follow.",
        mobileCollapse: "stack",
        defaultProps: {
          panelTint: "#FFF0F5",
        },
      },
      {
        id: "stats_plus_copy",
        label: "Stats row",
        description: "Big numbers with a supporting line.",
        mobileCollapse: "stack",
      },
      {
        id: "experience_panels",
        label: "Experience + activities",
        description: "Two side-by-side cards for booth experience and live schedule.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          panelTint: "#F0F9F4",
          leftPanelTitle: "What you'll experience",
          rightPanelTitle: "Booth activities",
          activitiesCtaLabel: "View full schedule",
          activities: [
            { time: "10:00 AM", title: "Live product demo" },
            { time: "1:00 PM", title: "Expert Q&A" },
            { time: "3:00 PM", title: "Giveaway drawing" },
          ],
        },
      },
      {
        id: "session_about",
        label: "Session about + image",
        description: "Session copy with bullet highlights and a photo on the right.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
        },
      },
      {
        id: "problem_grid",
        label: "Problem statement grid",
        description: "Eyebrow label, headline, and three-column pain-point icons.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          eyebrow: "The problem",
        },
      },
      {
        id: "solution_features",
        label: "Solution features grid",
        description: "Product headline with four-column feature icons.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          eyebrow: "The solution",
        },
      },
      {
        id: "community_stats",
        label: "Community stats row",
        description: "Uppercase headline with five large stat columns on a muted band.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          background: "muted",
        },
      },
      {
        id: "awards_grid",
        label: "Awards & recognition",
        description: "Four icon cards on a muted band for accolades and social proof.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          background: "muted",
          iconStyle: "accent",
        },
      },
      {
        id: "topic_checklist",
        label: "Topic checklist",
        description: "Two-column checklist of discussion topics or agenda items.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
        },
      },
      {
        id: "benefits_panel",
        label: "Benefits panel",
        description: "Dark card with background photo and white checklist benefits.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          panelTint: "#1B4332",
        },
      },
      {
        id: "learn_cards",
        label: "Learning outcome cards",
        description: "Two-by-two tinted cards with checkmarks for workshop outcomes.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          panelTint: "#F0F7FF",
        },
      },
      {
        id: "impact_stats",
        label: "Impact stats band",
        description: "Uppercase headline, subtitle, three stat columns, and footer link.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          background: "white",
        },
      },
      {
        id: "audience_row",
        label: "Audience icon row",
        description: "Centered uppercase headline with a row of audience icons and labels.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          iconStyle: "accent",
          panelTint: "#FFF0E8",
        },
      },
      {
        id: "benefit_cards_row",
        label: "Benefit cards row",
        description: "Five-column benefit cards with tinted icon circles for conference pages.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          iconStyle: "accent",
          panelTint: "#F3EFFF",
        },
      },
    ]),
  },
  team: {
    type: "team",
    label: "Team",
    fallbackLayout: "card_grid",
    layouts: layouts("team", [
      { id: "card_grid", label: "Photo cards", description: "Photo fills the card.", mobileCollapse: "stack" },
      { id: "compact_list", label: "Name rows", description: "Avatars and roles in a compact list.", mobileCollapse: "stack" },
      { id: "featured_plus_grid", label: "Featured + list", description: "Lead portrait beside a compact list.", mobileCollapse: "stack" },
      { id: "four_column", label: "Four across", description: "Portraits in a row, no boxes.", mobileCollapse: "stack" },
    ]),
  },
  meeting_booking: {
    type: "meeting_booking",
    label: "Meeting booking",
    fallbackLayout: "embed_calendly",
    layouts: layouts("meeting_booking", [
      {
        id: "embed_calendly",
        label: "Calendar embed",
        description: "Embedded scheduling widget.",
        hiddenProps: ["form_id", "ctaLabel", "ctaUrl", "submitLabel", "panelTint"],
      },
      {
        id: "inline_form",
        label: "Inline form",
        description: "Short booking form inline.",
        hiddenProps: ["embedUrl", "ctaLabel", "ctaUrl", "submitLabel", "panelTint"],
      },
      {
        id: "cta_to_external",
        label: "CTA to external",
        description: "Button linking to external scheduler.",
        hiddenProps: ["embedUrl", "form_id", "submitLabel", "panelTint"],
      },
      {
        id: "scheduler_panel",
        label: "Scheduler panel",
        description: "Tinted panel linking to your form or Calendly.",
        hiddenProps: ["ctaLabel", "ctaUrl"],
        defaultProps: { panelTint: "#F0F7FF", background: "white", submitLabel: "Schedule Meeting" },
      },
    ]),
  },
  tickets: {
    type: "tickets",
    label: "Tickets",
    fallbackLayout: "ticket_stubs",
    layouts: layouts("tickets", [
      {
        id: "ticket_stubs",
        label: "Ticket stubs",
        description: "Ticket-shaped cards with tear line and barcode on a dark stage.",
      },
      {
        id: "pricing_columns",
        label: "Pricing columns",
        description: "Clean price columns with a dark spotlight tier.",
      },
      {
        id: "pass_rows",
        label: "Pass list",
        description: "Editorial rows beside the event details. Good for many ticket types.",
        mobileCollapse: "stack",
      },
    ]),
  },
  exhibitors: {
    type: "exhibitors",
    label: "Exhibitor booths",
    fallbackLayout: "tier_showcase",
    layouts: layouts("exhibitors", [
      {
        id: "tier_showcase",
        label: "Tier cards",
        description: "Platinum, gold and silver cards with what each booth includes.",
      },
      {
        id: "exhibit_pitch",
        label: "Pitch & packages",
        description: "Audience stats beside a compact package list.",
        mobileCollapse: "stack",
      },
    ]),
  },
  book_demo: {
    type: "book_demo",
    label: "Book a demo",
    fallbackLayout: "form_card",
    layouts: layouts("book_demo", [
      {
        id: "form_card",
        label: "Form card",
        description: "Headline with your form or an embed in a card.",
      },
      {
        id: "split_bullets_form",
        label: "Split",
        description: "Equal columns: numbered reasons facing the form.",
        mobileCollapse: "stack",
      },
      {
        id: "sticky_sidebar_form",
        label: "Sidebar",
        description: "Story cards with a narrow booking rail on the right.",
        mobileCollapse: "stack",
      },
      {
        id: "datetime_form",
        label: "Date & time form",
        description: "Centered booking panel.",
        layoutPickerHidden: true,
      },
      {
        id: "rsvp_panel",
        label: "RSVP panel",
        description: "Tinted panel with a short RSVP form.",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          panelTint: "#FFF5F2",
          submitLabel: "RSVP now",
        },
      },
      {
        id: "invitation_request",
        label: "Invitation request",
        description: "Tinted panel to request a limited invitation.",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
          submitLabel: "Request invitation",
        },
      },
    ]),
  },
  speakers: {
    type: "speakers",
    label: "Speakers",
    fallbackLayout: "card_grid",
    layouts: layouts("speakers", [
      { id: "card_grid", label: "Talk cards", description: "Session cards with photo, name, and talk line.", mobileCollapse: "stack" },
      { id: "speaker_row", label: "Program list", description: "Numbered rundown with talk description on the right.", mobileCollapse: "stack" },
      { id: "featured_keynote", label: "Keynote stage", description: "Click a speaker to show them large on the right.", mobileCollapse: "stack" },
      { id: "horizontal_scroll", label: "Spotlight", description: "Large portraits for everyone on stage.", mobileCollapse: "stack" },
      {
        id: "speaker_profile",
        label: "Speaker profile",
        description: "Featured speaker bio with photo and social links.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          panelTint: "#F3EFFF",
          titleStyle: "uppercase",
        },
      },
      {
        id: "trainer_profile",
        label: "Trainer profile",
        description: "Trainer photo, bio, and LinkedIn on a light blue panel.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          panelTint: "#F0F7FF",
          titleStyle: "uppercase",
        },
      },
    ]),
  },
  booth: {
    type: "booth",
    label: "Booth",
    fallbackLayout: "map_plus_details",
    layouts: layouts("booth", [
      { id: "map_plus_details", label: "Find us", description: "Booth number and directions beside a map.", mobileCollapse: "stack" },
      { id: "map_hero", label: "Map", description: "Full map with a booth pin and details card.", mobileCollapse: "stack" },
      { id: "floor_plan_image", label: "Floor plan", description: "Plan image with a booth callout on top.", mobileCollapse: "stack" },
      { id: "checklist_cards", label: "Wayfinding cards", description: "How to find the booth, one card at a time.", mobileCollapse: "stack" },
    ]),
  },
  schedule: {
    type: "schedule",
    label: "Event schedule",
    fallbackLayout: "timeline",
    layouts: layouts("schedule", [
      { id: "timeline", label: "Timeline", description: "Vertical session timeline." },
      { id: "day_tabs", label: "Day tabs", description: "Tabs per day with sessions." },
      { id: "simple_table", label: "Simple table", description: "Time and session table." },
      {
        id: "demo_slot_cards",
        label: "Demo slot cards",
        description: "Time-slot cards with reserve links and agenda footer.",
        mobileCollapse: "stack",
        defaultProps: {
          titleStyle: "uppercase",
          footerCtaLabel: "View full demo agenda",
        },
      },
      {
        id: "agenda_overview",
        label: "Agenda overview",
        description: "Configurable day tabs with session times and descriptions.",
        mobileCollapse: "stack",
        defaultProps: {
          titleStyle: "uppercase",
          days: [
            { key: "1", label: "Day 1" },
            { key: "2", label: "Day 2" },
            { key: "3", label: "Day 3" },
          ],
        },
      },
      {
        id: "curriculum_list",
        label: "Curriculum list",
        description: "Vertical workshop schedule with time rows and dividers.",
        mobileCollapse: "stack",
        defaultProps: {
          titleStyle: "uppercase",
        },
      },
      {
        id: "meetup_agenda",
        label: "Meetup agenda list",
        description: "Vertical agenda with bold times and accent session titles.",
        mobileCollapse: "stack",
        defaultProps: {
          titleStyle: "uppercase",
        },
      },
      {
        id: "agenda_highlights_split",
        label: "Agenda + highlights split",
        description: "Day tabs and sessions beside a special highlights icon grid.",
        mobileCollapse: "stack",
        defaultProps: {
          titleStyle: "uppercase",
          highlightsTitle: "Special highlights",
          days: [
            { key: "1", label: "Day 1" },
            { key: "2", label: "Day 2" },
            { key: "3", label: "Day 3" },
          ],
        },
      },
    ]),
  },
  giveaways: {
    type: "giveaways",
    label: "Giveaways",
    fallbackLayout: "prize_showcase",
    layouts: layouts("giveaways", [
      {
        id: "prize_showcase",
        label: "Prize cards",
        description: "Photo cards with winner badges and a CTA.",
      },
      {
        id: "prize_qr_split",
        label: "Scan to enter",
        description: "Prizes beside a QR scan panel.",
        mobileCollapse: "stack",
      },
      {
        id: "countdown_banner",
        label: "Countdown",
        description: "Dark banner with a live countdown to the drawing.",
      },
      {
        id: "rules_plus_cta",
        label: "How to enter",
        description: "Numbered rules with an enter button.",
      },
      {
        id: "prize_cards",
        label: "Icon prize cards",
        description: "Text prize cards with gift icons.",
        layoutPickerHidden: true,
      },
      {
        id: "prize_gallery",
        label: "Prize gallery",
        description: "Compact photo grid of prizes.",
        layoutPickerHidden: true,
      },
    ]),
  },
  metrics_footer: {
    type: "metrics_footer",
    label: "Metrics",
    fallbackLayout: "metric_cards",
    maxPerPage: 1,
    layouts: layouts("metrics_footer", [
      {
        id: "metric_cards",
        label: "Stat cards",
        description: "Label and icon above a large number on each card.",
      },
      {
        id: "number_row",
        label: "Number row",
        description: "Four numbers in a single band, with dividers.",
      },
      {
        id: "split_highlight",
        label: "Highlight + stats",
        description: "One featured number beside a scoreboard of the rest.",
        mobileCollapse: "stack",
      },
      {
        id: "dark_bar",
        label: "Dark metrics bar",
        description: "Navy footer with custom stat columns.",
        layoutPickerHidden: true,
      },
      {
        id: "qr_footer",
        label: "QR footer bar",
        description: "Dark footer with message and scannable QR code.",
        layoutPickerHidden: true,
      },
      {
        id: "site_footer_bar",
        label: "Site footer bar",
        description: "Light footer with logo, copyright, and social icons.",
        layoutPickerHidden: true,
      },
    ]),
  },
  resources: {
    type: "resources",
    label: "Resources",
    fallbackLayout: "download_cards",
    layouts: layouts("resources", [
      {
        id: "download_cards",
        label: "Download cards",
        description: "Cards with a download action for each file.",
      },
      {
        id: "featured_resource",
        label: "Featured",
        description: "One featured download, with the rest as a list.",
        mobileCollapse: "stack",
      },
      {
        id: "link_list",
        label: "Link list",
        description: "A clean list of resource links.",
      },
      {
        id: "deliverables_grid",
        label: "Takeaways",
        description: "What attendees leave with, as an icon grid.",
        mobileCollapse: "stack",
      },
      {
        id: "past_highlights",
        label: "Past event highlights",
        description: "Video thumbnail beside highlight stats.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
      },
      {
        id: "recognition_past_split",
        label: "Recognition + past split",
        description: "Awards beside past-event stats.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
      },
      {
        id: "meetup_highlights",
        label: "Meetup highlights",
        description: "Stats and a photo strip.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
      },
    ]),
  },
  testimonials: {
    type: "testimonials",
    label: "Testimonials",
    fallbackLayout: "cards",
    layouts: layouts("testimonials", [
      {
        id: "cards",
        label: "Quote cards",
        description: "Even grid of quote cards.",
        mobileCollapse: "stack",
      },
      {
        id: "single_quote",
        label: "Featured quote",
        description: "One quote at a time, arrows cycle the rest.",
        mobileCollapse: "full_width",
      },
      {
        id: "logo_quote_grid",
        label: "Logo + quote",
        description: "Company mark above each quote.",
        mobileCollapse: "stack",
      },
      {
        id: "carousel",
        label: "Carousel",
        description: "Auto-play cards with left and right arrows.",
        mobileCollapse: "full_width",
      },
      {
        id: "community_love",
        label: "Community love",
        description: "Peach panel with avatar, quote, and attribution.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          panelTint: "#FFF5F2",
        },
      },
    ]),
  },
  cta_banner: {
    type: "cta_banner",
    label: "CTA banner",
    fallbackLayout: "full_width_band",
    layouts: layouts("cta_banner", [
      { id: "full_width_band", label: "Full width band", description: "Accent band with headline and button." },
      { id: "split_image", label: "Split · image", description: "Copy and CTA beside an image." },
      { id: "minimal_centered", label: "Minimal centered", description: "Simple centered headline and link." },
      {
        id: "dual_action_cards",
        label: "Dual action cards",
        description: "Two side-by-side CTA cards for reserve and book actions.",
        mobileCollapse: "stack",
      },
      {
        id: "countdown_register",
        label: "Countdown",
        description: "Live countdown to an end date with a register CTA.",
      },
      {
        id: "limited_seats_band",
        label: "Limited seats band",
        description: "Accent band with urgency copy and reserve button.",
        layoutPickerHidden: true,
      },
    ]),
  },
  faq: {
    type: "faq",
    label: "FAQ",
    fallbackLayout: "accordion",
    layouts: layouts("faq", [
      {
        id: "accordion",
        label: "Accordion",
        description: "One column of expandable questions.",
      },
      {
        id: "two_column",
        label: "Two column",
        description: "Question list on the left, answer panel on the right.",
        mobileCollapse: "stack",
      },
      {
        id: "compact_list",
        label: "Open list",
        description: "Numbered questions with answers always visible.",
      },
      {
        id: "faq_register_split",
        label: "FAQ + pricing split",
        description: "Accordion FAQ beside pricing tiers and register button.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
      },
    ]),
  },
  contact: {
    type: "contact",
    label: "Contact us",
    fallbackLayout: "form_plus_info",
    layouts: layouts("contact", [
      {
        id: "form_plus_info",
        label: "Details + form",
        description: "Email, phone, and address cards beside the form.",
        mobileCollapse: "stack",
      },
      {
        id: "map_plus_form",
        label: "Map + form",
        description: "Map stage on the left, capture form on the right.",
        mobileCollapse: "stack",
      },
      {
        id: "form_only",
        label: "Form",
        description: "Centered headline and a single contact form.",
      },
    ]),
  },
  venue: {
    type: "venue",
    label: "Venue & map",
    fallbackLayout: "photo_plus_map",
    layouts: layouts("venue", [
      {
        id: "photo_plus_map",
        label: "Photo + map",
        description: "Venue photo and address beside an embed map.",
        mobileCollapse: "stack",
      },
      {
        id: "venue_map_split",
        label: "Copy + map",
        description: "Venue name and address beside a square map.",
        mobileCollapse: "stack",
      },
      {
        id: "details_with_photo",
        label: "Copy + photo",
        description: "Venue name and address beside a photo.",
        mobileCollapse: "stack",
      },
      {
        id: "conference_venue_card",
        label: "Venue card",
        description: "Large photo card with address, directions, and amenities.",
        mobileCollapse: "stack",
        layoutPickerHidden: true,
        defaultProps: {
          titleStyle: "uppercase",
        },
      },
    ]),
  },
};

export function getBlockDef(type: string): BlockTypeDef | undefined {
  return BLOCK_CATALOG[type];
}

export function getBlockLayouts(type: string, activeLayoutId?: string): BlockLayoutDef[] {
  const all = BLOCK_CATALOG[type]?.layouts ?? [];
  const publicLayouts = all.filter((l) => !l.layoutPickerHidden);
  const active = activeLayoutId ? all.find((l) => l.id === activeLayoutId) : undefined;
  // Template-only layouts replace the generic picker set. Do not keep showing
  // the previous public layouts (e.g. icon_grid next to audience_row).
  if (active?.layoutPickerHidden) return [active];
  return publicLayouts;
}

export function resolveLayoutId(
  type: string,
  props: Record<string, unknown> | undefined,
): string {
  const def = BLOCK_CATALOG[type];
  if (!def) return "";
  const raw = String(props?.layout ?? "").trim();
  if (raw && def.layouts.some((l) => l.id === raw)) return raw;
  return def.fallbackLayout;
}

export function getLayoutDef(type: string, layoutId: string): BlockLayoutDef | undefined {
  return BLOCK_CATALOG[type]?.layouts.find((l) => l.id === layoutId);
}

/** Props to apply when user picks a layout in the inspector. */
export function layoutChangePatch(
  type: string,
  layoutId: string,
): Record<string, unknown> {
  const layout = getLayoutDef(type, layoutId);
  // Hero, nav, CTA, Trusted by, Testimonials, Why meet us, Team, Speakers, Schedule, Booth, Giveaways,
  // Resources, Book a demo, Contact, Metrics, and FAQ layout switches are structural only — never wipe colors/images/copy via defaultProps.
  const patch: Record<string, unknown> =
    type === "hero" || type === "cta_banner" || type === "site_navigation" || type === "trusted_by" || type === "testimonials" || type === "why_meet_us" || type === "team" || type === "speakers" || type === "schedule" || type === "booth" || type === "giveaways" || type === "resources" || type === "book_demo" || type === "contact" || type === "metrics_footer" || type === "faq" || type === "venue"
      ? { layout: layoutId }
      : { layout: layoutId, ...(layout?.defaultProps ?? {}) };

  // Plain has no bar behind it, so it needs dark type on the page.
  if (type === "site_navigation" && layoutId === "plain_minimal") patch.variant = "light";

  if (type === "hero") {
    switch (layoutId) {
      case "split_image_right":
      case "meeting_accelerator":
        Object.assign(patch, { contentAlign: "left" });
        break;
      case "centered_gradient":
        Object.assign(patch, { contentAlign: "center" });
        break;
      case "full_bleed_image":
        Object.assign(patch, { contentAlign: "center" });
        break;
      case "minimal_headline":
        Object.assign(patch, { contentAlign: "center" });
        break;
      case "booth_traffic":
        Object.assign(patch, {
          ...(layout?.defaultProps ?? {}),
          variant: "solid",
          solidColor: "#0A1A1A",
          contentAlign: "left",
          minHeight: "large",
          showBadge: true,
          badgeText: "Visit us at",
          primaryCtaAnchor: "giveaways",
          secondaryCtaAnchor: "booth",
        });
        break;
      case "speaker_spotlight":
        Object.assign(patch, {
          variant: "solid",
          solidColor: "#F3EFFF",
          contentAlign: "left",
          minHeight: "large",
          showBadge: true,
          badgeText: "Speaking at",
          primaryCtaAnchor: "cta-banner",
        });
        break;
      case "product_launch_hub":
        Object.assign(patch, {
          variant: "solid",
          solidColor: "#FBF9F7",
          contentAlign: "left",
          minHeight: "large",
          showBadge: true,
          badgeText: "Launching at",
          primaryCtaAnchor: "schedule",
          secondaryCtaAnchor: "the-solution",
        });
        break;
      case "giveaway_focused":
        Object.assign(patch, {
          variant: "solid",
          solidColor: "#FFF0F5",
          contentAlign: "left",
          minHeight: "large",
          showBadge: true,
          badgeText: "Win big at",
          primaryCtaAnchor: "book-demo",
          secondaryCtaAnchor: "booth",
        });
        break;
      case "conference_summit":
        Object.assign(patch, {
          variant: "solid",
          solidColor: "#0A0A12",
          contentAlign: "left",
          minHeight: "large",
          showBadge: false,
          primaryCtaAnchor: "registration",
          secondaryCtaAnchor: "schedule",
        });
        break;
      case "executive_dinner":
        Object.assign(patch, {
          variant: "image",
          contentAlign: "left",
          minHeight: "large",
          showBadge: false,
          overlayColor: "#0D2818",
          primaryCtaAnchor: "registration",
          secondaryCtaText: "",
        });
        break;
      case "workshop_training":
        Object.assign(patch, {
          variant: "solid",
          solidColor: "#F0F7FF",
          contentAlign: "left",
          minHeight: "large",
          showBadge: false,
          primaryCtaAnchor: "registration",
          secondaryCtaAnchor: "resources",
        });
        break;
      case "community_meetup":
        Object.assign(patch, {
          variant: "solid",
          solidColor: "#FFF5F2",
          contentAlign: "left",
          minHeight: "large",
          showBadge: false,
          primaryCtaAnchor: "registration",
          secondaryCtaText: "",
        });
        break;
      case "saas_conference":
        Object.assign(patch, {
          variant: "image",
          contentAlign: "center",
          minHeight: "large",
          showBadge: true,
          badgeText: "India's largest SaaS community event",
          overlayColor: "#0A0618",
          primaryCtaAnchor: "registration",
          secondaryCtaAnchor: "schedule",
        });
        break;
      default:
        Object.assign(patch, layout?.defaultProps ?? {});
        break;
    }
  }

  if (type === "site_navigation" && layoutId === "transparent_over_hero") {
    Object.assign(patch, {
      variant: "dark",
    });
  }

  if (type === "meeting_booking" && layoutId === "inline_form") {
    Object.assign(patch, { background: "mist" });
  }

  if (type === "meeting_booking" && layoutId === "scheduler_panel") {
    Object.assign(patch, { panelTint: "#F0F7FF", background: "white" });
  }

  if (type === "why_meet_us" && layoutId === "experience_panels") {
    Object.assign(patch, {
      panelTint: "#F0F9F4",
      leftPanelTitle: "What you'll experience",
      rightPanelTitle: "Booth activities",
      activitiesCtaLabel: "View full schedule",
      activities: [
        { time: "10:00 AM", title: "Live product demo" },
        { time: "1:00 PM", title: "Expert Q&A" },
        { time: "3:00 PM", title: "Giveaway drawing" },
      ],
    });
  }

  if (type === "why_meet_us" && layoutId === "session_about") {
    Object.assign(patch, { titleStyle: "uppercase" });
  }

  if (type === "why_meet_us" && layoutId === "problem_grid") {
    Object.assign(patch, { titleStyle: "uppercase", eyebrow: "The problem", iconStyle: "accent" });
  }

  if (type === "why_meet_us" && layoutId === "solution_features") {
    Object.assign(patch, { titleStyle: "uppercase", eyebrow: "The solution", iconStyle: "accent" });
  }

  if (type === "why_meet_us" && layoutId === "how_to_win") {
    Object.assign(patch, { panelTint: "#FFF0F5" });
  }

  if (type === "speakers" && layoutId === "speaker_profile") {
    Object.assign(patch, { panelTint: "#F3EFFF" });
  }

  if (type === "speakers" && layoutId === "trainer_profile") {
    Object.assign(patch, { panelTint: "#F0F7FF" });
  }

  if (type === "why_meet_us" && layoutId === "community_stats") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      background: "muted",
      items: [
        { stat: "3,000+", title: "Attendees" },
        { stat: "500+", title: "Companies" },
        { stat: "120+", title: "Speakers" },
        { stat: "50+", title: "Sessions" },
        { stat: "200+", title: "Sponsors" },
      ],
    });
  }

  if (type === "why_meet_us" && layoutId === "awards_grid") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      background: "muted",
      iconStyle: "accent",
      items: [
        { icon: "zap", title: "Best SaaS community event in India" },
        { icon: "users", title: "4.9/5 attendee satisfaction rating" },
        { icon: "chart", title: "Featured in Economic Times & Inc42" },
        { icon: "target", title: "500+ companies represented annually" },
      ],
    });
  }

  if (type === "why_meet_us" && layoutId === "topic_checklist") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      items: [
        { title: "AI & automation in enterprise IT" },
        { title: "Security & compliance at scale" },
        { title: "Cloud cost optimisation" },
        { title: "Building high-performing tech teams" },
      ],
    });
  }

  if (type === "why_meet_us" && layoutId === "benefits_panel") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      panelTint: "#1B4332",
      items: [
        { title: "Peer-to-peer networking with senior leaders" },
        { title: "Curated roundtable discussions" },
        { title: "Fine-dining experience" },
        { title: "Actionable insights you can apply immediately" },
      ],
    });
  }

  if (type === "why_meet_us" && layoutId === "learn_cards") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      panelTint: "#F0F7FF",
      items: [
        { title: "Measure event impact" },
        { title: "Prove event ROI" },
        { title: "Track & attribute pipeline" },
        { title: "Optimize future events" },
      ],
    });
  }

  if (type === "why_meet_us" && layoutId === "impact_stats") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      subtitle: "Companies achieved results with our workshops.",
      footerCtaLabel: "View testimonials",
      footerCtaAnchor: "impact",
      items: [
        { stat: "98%", title: "Found it valuable" },
        { stat: "4.8/5", title: "Average rating" },
        { stat: "40+", title: "Workshops done" },
      ],
    });
  }

  if (type === "why_meet_us" && layoutId === "audience_row") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      iconStyle: "accent",
      panelTint: "#FFF0E8",
      items: [
        { icon: "rocket", title: "Founders", body: "" },
        { icon: "layers", title: "Product people", body: "" },
        { icon: "target", title: "Marketers", body: "" },
        { icon: "briefcase", title: "Operators", body: "" },
        { icon: "users", title: "Anyone in SaaS!", body: "" },
      ],
    });
  }

  if (type === "trusted_by" && (layoutId === "sponsor_grid" || layoutId === "sponsor_tiers")) {
    Object.assign(patch, {
      titleStyle: "uppercase",
    });
  }

  if (type === "testimonials" && layoutId === "community_love") {
    Object.assign(patch, {
      panelTint: "#FFF5F2",
    });
  }

  if (type === "why_meet_us" && layoutId === "benefit_cards_row") {
    Object.assign(patch, {
      panelTint: "#F3EFFF",
      iconStyle: "accent",
    });
  }

  if (type === "book_demo" && layoutId === "rsvp_panel") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      panelTint: "#FFF5F2",
      submitLabel: "RSVP now",
    });
  }

  if (type === "book_demo" && layoutId === "invitation_request") {
    Object.assign(patch, {
      titleStyle: "uppercase",
      submitLabel: "Request invitation",
    });
  }

  if (type === "venue" && layoutId === "conference_venue_card") {
    Object.assign(patch, {
      titleStyle: "uppercase",
    });
  }

  return patch;
}
