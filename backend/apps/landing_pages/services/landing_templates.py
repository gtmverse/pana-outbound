"""Built-in landing page template schemas (professional block library)."""

from __future__ import annotations

import copy
import uuid
from typing import Any


def _starter_props() -> dict[str, dict[str, Any]]:
    from apps.landing_pages.services.landing_generator import SECTION_STARTER_PROPS

    return SECTION_STARTER_PROPS


def _base_page_envelope() -> dict[str, Any]:
    return {
        "version": 1,
        "branding": {"favicon_url": "", "site_title": ""},
        "theme": {
            "accent_hex": "#4f46e5",
            "page_bg": "#f4f4f5",
            "heading_font": "",
            "body_font": "",
        },
        "share_utm": {
            "utm_source": "",
            "utm_medium": "",
            "utm_campaign": "",
            "utm_term": "",
            "utm_content": "",
        },
        "seo": {
            "meta_title": "",
            "meta_description": "",
            "og_image_url": "",
            "noindex": False,
        },
    }


# Retired template-only layouts → public catalog layouts.
_RETIRED_LAYOUTS = {
    "why_meet_us": {
        "audience_row": "icon_grid",
        "experience_panels": "icon_grid",
        "session_about": "two_column",
        "problem_grid": "icon_grid",
        "solution_features": "icon_grid",
        "community_stats": "stats_plus_copy",
        "awards_grid": "icon_grid",
        "topic_checklist": "icon_grid",
        "benefits_panel": "two_column",
        "learn_cards": "icon_grid",
        "impact_stats": "stats_plus_copy",
        "benefit_cards_row": "icon_grid",
    },
    "book_demo": {
        "rsvp_panel": "form_card",
        "invitation_request": "form_card",
    },
    "hero": {
        "booth_traffic": "meeting_accelerator",
        "speaker_spotlight": "split_image_right",
        "product_launch_hub": "split_image_right",
        "giveaway_focused": "split_image_right",
        "conference_summit": "split_image_right",
        "workshop_training": "split_image_right",
        "community_meetup": "split_image_right",
        "executive_dinner": "full_bleed_image",
        "saas_conference": "full_bleed_image",
        "minimal_headline": "centered_gradient",
    },
    "speakers": {
        "speaker_profile": "card_grid",
        "trainer_profile": "card_grid",
    },
    "trusted_by": {
        "sponsor_grid": "logo_grid",
        "sponsor_tiers": "logo_grid",
    },
    "resources": {
        "past_highlights": "featured_resource",
        "recognition_past_split": "featured_resource",
        "meetup_highlights": "featured_resource",
    },
    "testimonials": {
        "community_love": "single_quote",
    },
    "cta_banner": {
        "limited_seats_band": "full_width_band",
    },
    "venue": {
        "conference_venue_card": "details_with_photo",
    },
}


def migrate_retired_landing_sections(schema: dict[str, Any] | None) -> bool:
    """Replace leftover Registration blocks and one-off template layouts in place.

    Returns True when the schema dict was mutated.
    """
    if not isinstance(schema, dict):
        return False
    changed = False
    sections = schema.get("sections")
    if not isinstance(sections, list):
        return False
    for section in sections:
        if not isinstance(section, dict):
            continue
        if section.get("type") == "registration":
            section["type"] = "book_demo"
            props = section.get("props")
            if not isinstance(props, dict):
                props = {}
                section["props"] = props
            props["layout"] = "form_card"
            changed = True
            continue
        props = section.get("props")
        if not isinstance(props, dict):
            continue
        layout = str(props.get("layout") or "").strip()
        replacement = _RETIRED_LAYOUTS.get(str(section.get("type") or ""), {}).get(layout)
        if replacement:
            props["layout"] = replacement
            changed = True
    return changed


def build_landing_schema(
    section_specs: list[tuple[str, dict[str, Any] | None]],
) -> dict[str, Any]:
    """Build a full landing document from section types and optional prop overrides."""
    starters = _starter_props()
    schema = _base_page_envelope()
    sections: list[dict[str, Any]] = []

    for section_type, overrides in section_specs:
        props = copy.deepcopy(starters.get(section_type, {}))
        anchor_id = section_type.replace("_", "-")
        if overrides:
            ov = copy.deepcopy(overrides)
            custom_anchor = ov.pop("_anchor_id", None)
            if custom_anchor:
                anchor_id = str(custom_anchor)
            props.update(ov)
        sections.append(
            {
                "id": str(uuid.uuid4()),
                "type": section_type,
                "anchor_id": anchor_id,
                "props": props,
            }
        )

    schema["sections"] = sections
    return schema


# Navigation presets aligned with each template's section anchors.
_NAV_MODERN = {
    "cta_label": "Book a demo",
    "cta_anchor_id": "book-demo",
    "links": [
        {"label": "Speakers", "anchor_id": "speakers", "external_url": ""},
        {"label": "Schedule", "anchor_id": "schedule", "external_url": ""},
        {"label": "FAQ", "anchor_id": "faq", "external_url": ""},
        {"label": "Contact", "anchor_id": "contact", "external_url": ""},
    ],
}

_NAV_CONFERENCE = {
    "cta_label": "Register",
    "cta_anchor_id": "cta-banner",
    "links": [
        {"label": "Speakers", "anchor_id": "speakers", "external_url": ""},
        {"label": "Schedule", "anchor_id": "schedule", "external_url": ""},
        {"label": "FAQ", "anchor_id": "faq", "external_url": ""},
    ],
}

_NAV_BOOTH = {
    "cta_label": "Book a demo",
    "cta_anchor_id": "book-demo",
    "links": [
        {"label": "Booth", "anchor_id": "booth", "external_url": ""},
        {"label": "Giveaways", "anchor_id": "giveaways", "external_url": ""},
        {"label": "Contact", "anchor_id": "contact", "external_url": ""},
    ],
}

_NAV_WEBINAR = {
    "cta_label": "Book a demo",
    "cta_anchor_id": "book-demo",
    "links": [
        {"label": "Why join", "anchor_id": "why-meet-us", "external_url": ""},
        {"label": "Resources", "anchor_id": "resources", "external_url": ""},
    ],
}

_NAV_PRODUCT_LAUNCH = {
    "cta_label": "Book a demo",
    "cta_anchor_id": "book-demo",
    "links": [
        {"label": "Why us", "anchor_id": "why-meet-us", "external_url": ""},
        {"label": "Testimonials", "anchor_id": "testimonials", "external_url": ""},
        {"label": "FAQ", "anchor_id": "faq", "external_url": ""},
    ],
}

_NAV_NETWORKING = {
    "cta_label": "Register",
    "cta_anchor_id": "registration",
    "links": [
        {"label": "Schedule", "anchor_id": "schedule", "external_url": ""},
        {"label": "Team", "anchor_id": "team", "external_url": ""},
        {"label": "Contact", "anchor_id": "contact", "external_url": ""},
    ],
}

_NAV_WORKSHOP = {
    "cta_label": "Reserve your seat",
    "cta_anchor_id": "cta-banner",
    "links": [
        {"label": "Schedule", "anchor_id": "schedule", "external_url": ""},
        {"label": "Resources", "anchor_id": "resources", "external_url": ""},
        {"label": "FAQ", "anchor_id": "faq", "external_url": ""},
    ],
}

_NAV_SUMMIT = {
    "cta_label": "Get tickets",
    "cta_anchor_id": "cta-banner",
    "links": [
        {"label": "Speakers", "anchor_id": "speakers", "external_url": ""},
        {"label": "Schedule", "anchor_id": "schedule", "external_url": ""},
        {"label": "Partners", "anchor_id": "trusted-by", "external_url": ""},
    ],
}

_NAV_MEETING_ACCELERATOR = {
    "cta_label": "Book a meeting",
    "cta_anchor_id": "book-demo",
    "links": [
        {"label": "Why us", "anchor_id": "why-meet-us", "external_url": ""},
        {"label": "Team", "anchor_id": "team", "external_url": ""},
        {"label": "Giveaways", "anchor_id": "giveaways", "external_url": ""},
        {"label": "Resources", "anchor_id": "resources", "external_url": ""},
    ],
}

_MEETING_ACCELERATOR_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1551288049-bebda4e38f71"
    "?auto=format&fit=crop&w=1200&q=80"
)

_NAV_BOOTH_TRAFFIC = {
    "cta_label": "Claim Your Gift",
    "cta_anchor_id": "giveaways",
    "links": [
        {"label": "Experience", "anchor_id": "why-meet-us", "external_url": ""},
        {"label": "Rewards", "anchor_id": "giveaways", "external_url": ""},
        {"label": "Find us", "anchor_id": "booth", "external_url": ""},
    ],
}

_BOOTH_TRAFFIC_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1540575467063-178a50c2df87"
    "?auto=format&fit=crop&w=1200&q=80"
)

_NAV_SPEAKER_SPOTLIGHT = {
    "cta_label": "Reserve your seat",
    "cta_anchor_id": "cta-banner",
    "links": [
        {"label": "Session", "anchor_id": "why-meet-us", "external_url": ""},
        {"label": "Speaker", "anchor_id": "speakers", "external_url": ""},
        {"label": "Giveaways", "anchor_id": "giveaways", "external_url": ""},
    ],
}

_SPEAKER_SPOTLIGHT_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1560250097-0b93528c311a"
    "?auto=format&fit=crop&w=800&q=80"
)

_SPEAKER_SPOTLIGHT_STAGE_IMAGE = (
    "https://images.unsplash.com/photo-1492684223066-81342ee5ff30"
    "?auto=format&fit=crop&w=1200&q=80"
)

_PRIZE_IPAD_IMAGE = (
    "https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0"
    "?auto=format&fit=crop&w=600&q=80"
)

_PRIZE_AIRPODS_IMAGE = (
    "https://images.unsplash.com/photo-1606220945770-b5b6c2c55bf1"
    "?auto=format&fit=crop&w=600&q=80"
)

_PRIZE_GIFT_CARD_IMAGE = (
    "https://images.unsplash.com/photo-1549465220-1a8b9238cd48"
    "?auto=format&fit=crop&w=600&q=80"
)

_PRIZE_IPHONE_IMAGE = (
    "https://images.unsplash.com/photo-1434493789847-2f02dc6ca35d"
    "?auto=format&fit=crop&w=600&q=80"
)

_PRIZE_WATCH_IMAGE = (
    "https://images.unsplash.com/photo-1579586337278-3befd40fd17a"
    "?auto=format&fit=crop&w=600&q=80"
)

_PRODUCT_HUB_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1551288049-bebda4e38f71"
    "?auto=format&fit=crop&w=1200&q=80"
)

_NAV_PRODUCT_LAUNCH_HUB = {
    "cta_label": "Get early access",
    "cta_anchor_id": "schedule",
    "links": [
        {"label": "Problem", "anchor_id": "the-problem", "external_url": ""},
        {"label": "Solution", "anchor_id": "the-solution", "external_url": ""},
        {"label": "Demos", "anchor_id": "schedule", "external_url": ""},
        {"label": "Giveaways", "anchor_id": "giveaways", "external_url": ""},
    ],
}

_NAV_GIVEAWAY_FOCUSED = {
    "cta_label": "Book a demo",
    "cta_anchor_id": "book-demo",
    "links": [
        {"label": "How to win", "anchor_id": "how-to-win", "external_url": ""},
        {"label": "Prizes", "anchor_id": "giveaways", "external_url": ""},
        {"label": "Find us", "anchor_id": "booth", "external_url": ""},
    ],
}

_GIVEAWAY_FOCUSED_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1434493789847-2f02dc6ca35d"
    "?auto=format&fit=crop&w=1200&q=80"
)

_NAV_CONFERENCE_SUMMIT = {
    "cta_label": "Register now",
    "cta_anchor_id": "registration",
    "links": [
        {"label": "Agenda", "anchor_id": "schedule", "external_url": ""},
        {"label": "Speakers", "anchor_id": "speakers", "external_url": ""},
        {"label": "Sponsors", "anchor_id": "sponsors", "external_url": ""},
        {"label": "Venue", "anchor_id": "venue", "external_url": ""},
        {"label": "FAQ", "anchor_id": "faq", "external_url": ""},
    ],
}

_CONFERENCE_SUMMIT_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1540575467063-178a50c2df87"
    "?auto=format&fit=crop&w=1400&q=80"
)

_NAV_EXECUTIVE_DINNER = {
    "cta_label": "Request invite",
    "cta_anchor_id": "registration",
    "links": [
        {"label": "Topics", "anchor_id": "topics", "external_url": ""},
        {"label": "Guests", "anchor_id": "guests", "external_url": ""},
        {"label": "Venue", "anchor_id": "venue", "external_url": ""},
    ],
}

_EXECUTIVE_DINNER_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4"
    "?auto=format&fit=crop&w=1600&q=80"
)

_EXECUTIVE_DINNER_PANEL_IMAGE = (
    "https://images.unsplash.com/photo-1559339352-11d035aa65de"
    "?auto=format&fit=crop&w=1400&q=80"
)

_EXECUTIVE_DINNER_VENUE_IMAGE = (
    "https://images.unsplash.com/photo-1566073771259-6a8506099945"
    "?auto=format&fit=crop&w=1200&q=80"
)

_NAV_WORKSHOP_TRAINING = {
    "cta_label": "Reserve your seat",
    "cta_anchor_id": "registration",
    "links": [
        {"label": "Curriculum", "anchor_id": "curriculum", "external_url": ""},
        {"label": "Trainer", "anchor_id": "trainer", "external_url": ""},
        {"label": "Resources", "anchor_id": "resources", "external_url": ""},
    ],
}

_WORKSHOP_TRAINING_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1551288049-bebda4e38f71"
    "?auto=format&fit=crop&w=1200&q=80"
)

_NAV_COMMUNITY_MEETUP = {
    "cta_label": "RSVP now",
    "cta_anchor_id": "registration",
    "links": [
        {"label": "Agenda", "anchor_id": "agenda", "external_url": ""},
        {"label": "Venue", "anchor_id": "venue", "external_url": ""},
        {"label": "Highlights", "anchor_id": "highlights", "external_url": ""},
    ],
}

_COMMUNITY_MEETUP_HERO_IMAGE = (
    "https://images.unsplash.com/photo-1556761175-b413da4baf72"
    "?auto=format&fit=crop&w=1200&q=80"
)

_COMMUNITY_MEETUP_GALLERY_1 = (
    "https://images.unsplash.com/photo-1540575467063-178a50c2df87"
    "?auto=format&fit=crop&w=600&q=80"
)

_COMMUNITY_MEETUP_GALLERY_2 = (
    "https://images.unsplash.com/photo-1600880292203-757bb62b4baf"
    "?auto=format&fit=crop&w=600&q=80"
)

_COMMUNITY_MEETUP_GALLERY_3 = (
    "https://images.unsplash.com/photo-1505373877841-8d25f7d46678"
    "?auto=format&fit=crop&w=600&q=80"
)

_NAV_SAAS_CONFERENCE = {
    "cta_label": "Register now",
    "cta_anchor_id": "registration",
    "links": [
        {"label": "Agenda", "anchor_id": "schedule", "external_url": ""},
        {"label": "Speakers", "anchor_id": "speakers", "external_url": ""},
        {"label": "Sponsors", "anchor_id": "sponsors", "external_url": ""},
        {"label": "Venue", "anchor_id": "venue", "external_url": ""},
        {"label": "FAQ", "anchor_id": "faq", "external_url": ""},
    ],
}

_SAAS_CONFERENCE_HERO_IMAGE = _CONFERENCE_SUMMIT_HERO_IMAGE

_SAAS_CONFERENCE_VENUE_IMAGE = (
    "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab"
    "?auto=format&fit=crop&w=1200&q=80"
)

_SAAS_CONFERENCE_GALLERY = [
    "https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=400&q=80",
    "https://images.unsplash.com/photo-1505373877841-8d25f7d46678?auto=format&fit=crop&w=400&q=80",
    "https://images.unsplash.com/photo-1600880292203-757bb62b4baf?auto=format&fit=crop&w=400&q=80",
    "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=400&q=80",
    "https://images.unsplash.com/photo-1556761175-b413da4baf72?auto=format&fit=crop&w=400&q=80",
]

DEFAULT_BUILTIN_TEMPLATE_KEY = "meeting_accelerator"

BUILTIN_LANDING_TEMPLATES: dict[str, dict[str, Any]] = {
    "meeting_accelerator": {
        "name": "Meeting Accelerator",
        "description": (
            "Booth landing for trade shows — navy hero, quote + logos, team, "
            "demo booking, giveaways, resources, FAQ, and stat cards."
        ),
        "is_default": True,
        "section_specs": [
            ("site_navigation", _NAV_MEETING_ACCELERATOR),
            (
                "hero",
                {
                    "layout": "meeting_accelerator",
                    "variant": "solid",
                    "solidColor": "#000D21",
                    "showBadge": True,
                    "badgeText": "SaaSBOOMI 2027 · Booth B24",
                    "headline": "Accelerate pipeline at every booth conversation",
                    "subheadline": (
                        "Meet our team, see live demos, and leave with a "
                        "personalized meeting plan for your GTM motion."
                    ),
                    "primaryCtaText": "Book a meeting",
                    "primaryCtaAnchor": "book-demo",
                    "secondaryCtaText": "Why meet us",
                    "secondaryCtaAnchor": "why-meet-us",
                    "backgroundImageUrl": _MEETING_ACCELERATOR_HERO_IMAGE,
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "trusted_by",
                {
                    "layout": "quote_plus_logos",
                    "title": "Trusted by growth teams at",
                    "quote": "The booth conversations here turn into pipeline we can actually measure.",
                    "subtitle": "Revenue and event leaders from Series B to public SaaS.",
                    "logos": [
                        {"name": "Northwind", "url": ""},
                        {"name": "Contoso", "url": ""},
                        {"name": "Fabrikam", "url": ""},
                        {"name": "Tailspin", "url": ""},
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "layout": "icon_grid",
                    "title": "Why meet us",
                    "titleStyle": "uppercase",
                    "items": [
                        {
                            "icon": "target",
                            "title": "ICP-ready conversations",
                            "body": "Talk to buyers already evaluating event-led growth.",
                        },
                        {
                            "icon": "chart",
                            "title": "Prove booth ROI",
                            "body": "See how teams attribute pipeline back to every touchpoint.",
                        },
                        {
                            "icon": "users",
                            "title": "Meet the experts",
                            "body": "Solutions engineers and customer leaders on the floor.",
                        },
                        {
                            "icon": "zap",
                            "title": "Live product walkthrough",
                            "body": "Ship-ready workflows you can activate next week.",
                        },
                    ],
                },
            ),
            (
                "team",
                {
                    "layout": "featured_plus_grid",
                    "title": "Meet the team on the floor",
                    "subtitle": "The people who will run your demo and follow up after the show.",
                    "members": [
                        {"name": "Alex Morgan", "role": "Head of Events", "photo_url": "", "linkedin_url": ""},
                        {"name": "Jordan Lee", "role": "Solutions Engineer", "photo_url": "", "linkedin_url": ""},
                        {"name": "Casey Nguyen", "role": "Customer Success", "photo_url": "", "linkedin_url": ""},
                        {"name": "Sam Rivera", "role": "VP Growth", "photo_url": "", "linkedin_url": ""},
                    ],
                },
            ),
            (
                "book_demo",
                {
                    "layout": "split_bullets_form",
                    "title": "Book your meeting",
                    "subtitle": "Pick a time with our team on the floor — or after the show.",
                    "bullets": [
                        "ICP-ready walkthrough, not a pitch deck",
                        "Leave with a meeting plan for your GTM motion",
                        "Same-week follow-up from the booth team",
                    ],
                    "form_id": None,
                    "submitLabel": "Schedule meeting",
                },
            ),
            (
                "giveaways",
                {
                    "layout": "prize_showcase",
                    "title": "Booth giveaways",
                    "subtitle": "Scan in, enter to win, and pick up swag at the booth.",
                    "items": [
                        {
                            "name": "AirPods Pro",
                            "description": "Daily drawing at 4 PM.",
                            "image_url": "",
                            "winner_label": "Grand prize",
                        },
                        {
                            "name": "Premium swag kit",
                            "description": "Limited edition event bundle.",
                            "image_url": "",
                            "winner_label": "Booth pick",
                        },
                        {
                            "name": "Strategy session",
                            "description": "30-minute GTM consultation.",
                            "image_url": "",
                            "winner_label": "VIP",
                        },
                        {
                            "name": "Event playbook",
                            "description": "Printed + digital copy.",
                            "image_url": "",
                            "winner_label": "Free",
                        },
                    ],
                },
            ),
            (
                "resources",
                {
                    "layout": "featured_resource",
                    "title": "Take resources with you",
                    "subtitle": "Guides and templates from our events team.",
                    "ctaLabel": "Download",
                    "items": [
                        {"title": "Booth ROI playbook", "description": "PDF · 14 pages — how we attribute every booth conversation.", "url": ""},
                        {"title": "Meeting follow-up kit", "description": "Notion template", "url": ""},
                        {"title": "Event attribution guide", "description": "PDF · 8 pages", "url": ""},
                    ],
                },
            ),
            (
                "faq",
                {
                    "layout": "accordion",
                    "title": "Before you book",
                    "subtitle": "What teams usually ask at the booth.",
                    "items": [
                        {
                            "question": "How long is a booth meeting?",
                            "answer": "Most walkthroughs run 15–20 minutes. We can book a longer session after the show if you need a deeper dive.",
                        },
                        {
                            "question": "Who should I bring?",
                            "answer": "Bring the person who owns event ROI or pipeline — marketing, sales, or RevOps. One specialist from our side will join you.",
                        },
                        {
                            "question": "Do I need to visit the booth first?",
                            "answer": "No. Book a slot here, then find us at Booth B24. We’ll have your name on the board.",
                        },
                    ],
                },
            ),
            (
                "metrics_footer",
                {
                    "layout": "metric_cards",
                    "title": "Proof from the floor",
                    "subtitle": "What booth conversations have already delivered.",
                    "items": [
                        {"icon": "building", "value": "100+", "label": "Companies"},
                        {"icon": "trending", "value": "$2B+", "label": "Pipeline influenced"},
                        {"icon": "users", "value": "90%", "label": "Customer retention"},
                        {"icon": "zap", "value": "<60d", "label": "ROI"},
                    ],
                },
            ),
        ],
        "theme": {"accent_hex": "#0052CC", "page_bg": "#ffffff"},
    },
    "booth_traffic_generator": {
        "name": "Booth Traffic Generator",
        "description": (
            "Expo booth landing — forest hero, logo loop, experience panels, "
            "QR giveaways, map hero, and a highlighted metrics scoreboard."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_BOOTH_TRAFFIC,
                    "layout": "transparent_over_hero",
                    "variant": "dark",
                    "overlap_next": True,
                    "nav_theme": "booth_green",
                    "backgroundColor": "#0d2818",
                    "text_color": "#FFFFFF",
                    "cta_color": "#00A651",
                },
            ),
            (
                "hero",
                {
                    "layout": "meeting_accelerator",
                    "variant": "solid",
                    "solidColor": "#0A1A1A",
                    "showBadge": True,
                    "badgeText": "Visit us at",
                    "headline": "Booth #B12",
                    "subheadline": (
                        "See live demos, get expert advice, and unlock exclusive swag!"
                    ),
                    "primaryCtaText": "Claim Your Gift",
                    "primaryCtaAnchor": "giveaways",
                    "secondaryCtaText": "View Booth Location",
                    "secondaryCtaAnchor": "booth",
                    "backgroundImageUrl": _BOOTH_TRAFFIC_HERO_IMAGE,
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "trusted_by",
                {
                    "layout": "logo_loop",
                    "title": "Teams who stop by the booth",
                    "titleStyle": "uppercase",
                    "logos": [
                        {"name": "Superops", "url": ""},
                        {"name": "Zomentum", "url": ""},
                        {"name": "Whatfix", "url": ""},
                        {"name": "Rocketlane", "url": ""},
                        {"name": "Factors.ai", "url": ""},
                        {"name": "Gong", "url": ""},
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "layout": "icon_grid",
                    "title": "",
                    "leftPanelTitle": "What you'll experience",
                    "rightPanelTitle": "Booth activities",
                    "panelTint": "#F0F9F4",
                    "activitiesCtaLabel": "View Full Schedule",
                    "iconStyle": "accent",
                    "items": [
                        {
                            "icon": "zap",
                            "title": "Live product demos",
                            "body": "See the platform in action with real workflows.",
                        },
                        {
                            "icon": "users",
                            "title": "Expert consultations",
                            "body": "Talk to specialists who know your industry.",
                        },
                        {
                            "icon": "chart",
                            "title": "ROI walkthroughs",
                            "body": "Learn how teams measure booth impact.",
                        },
                        {
                            "icon": "target",
                            "title": "Strategy sessions",
                            "body": "Leave with a plan tailored to your GTM motion.",
                        },
                        {
                            "icon": "handshake",
                            "title": "Partner introductions",
                            "body": "Meet ecosystem partners on the floor.",
                        },
                    ],
                    "activities": [
                        {"time": "10:00 AM", "title": "Live product demo"},
                        {"time": "11:30 AM", "title": "ROI fireside chat"},
                        {"time": "1:00 PM", "title": "Customer success stories"},
                        {"time": "2:30 PM", "title": "Giveaway drawing"},
                        {"time": "4:00 PM", "title": "Happy hour at the booth"},
                    ],
                },
            ),
            (
                "giveaways",
                {
                    "layout": "prize_qr_split",
                    "title": "Scan QR & win exclusive rewards!",
                    "subtitle": "Visit our booth, scan the QR, and you could win!",
                    "panelTint": "#F0F9F4",
                    "qrCaption": "Scan at Booth B12 to participate",
                    "items": [
                        {
                            "name": "iPhone 16 Pro",
                            "description": "Grand prize giveaway",
                            "image_url": "",
                            "winner_label": "1 Winner",
                        },
                        {
                            "name": "iPad Air",
                            "description": "Daily booth drawing",
                            "image_url": "",
                            "winner_label": "1 Winner",
                        },
                        {
                            "name": "Apple Watch",
                            "description": "Scan-to-win reward",
                            "image_url": "",
                            "winner_label": "2 Winners",
                        },
                        {
                            "name": "Amazon gift card",
                            "description": "$250 gift card",
                            "image_url": "",
                            "winner_label": "5 Winners",
                        },
                    ],
                },
            ),
            (
                "booth",
                {
                    "layout": "map_hero",
                    "title": "Find us at the venue",
                    "subtitle": "Look for the green Pana booth near the demo theater.",
                    "boothNumber": "B12",
                    "hall": "Hall A",
                    "directions": "Enter from the main concourse and look for the green Pana booth.",
                    "checklist": [
                        {"label": "Look for the Pana green", "value": "Bright green booth branding"},
                        {"label": "Easy to find", "value": "Near the central demo theater"},
                    ],
                },
            ),
            (
                "metrics_footer",
                {
                    "layout": "split_highlight",
                    "title": "What the booth delivers",
                    "subtitle": "Numbers from last year’s floor.",
                    "items": [
                        {"icon": "users", "value": "2,400+", "label": "Booth visits"},
                        {"icon": "zap", "value": "680", "label": "Live demos"},
                        {"icon": "zap", "value": "310", "label": "Prizes claimed"},
                        {"icon": "trending", "value": "41%", "label": "Booked a follow-up"},
                    ],
                },
            ),
        ],
        "theme": {"accent_hex": "#00A651", "page_bg": "#ffffff"},
    },
    "speaker_spotlight": {
        "name": "Speaker Spotlight",
        "description": (
            "Session landing — speaker hero, session details, profile, dual CTAs, "
            "countdown giveaway, FAQ, and a number-row of proof."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_SPEAKER_SPOTLIGHT,
                    "layout": "logo_left_menu_right",
                    "variant": "light",
                    "overlap_next": False,
                    "backgroundColor": "#FFFFFF",
                    "text_color": "#1A1A1A",
                    "cta_color": "#5D3FD3",
                },
            ),
            (
                "hero",
                {
                    "layout": "split_image_right",
                    "variant": "solid",
                    "solidColor": "#F3EFFF",
                    "showBadge": True,
                    "badgeText": "Speaking at",
                    "headline": "Join Mathi Ganesh at SaaSBOOMi 2027",
                    "subheadline": "Why Most Event Sponsorships Fail to Generate Revenue",
                    "sessionDate": "18 March 2027",
                    "sessionTime": "2:00 PM – 2:45 PM",
                    "sessionLocation": "Main Stage",
                    "primaryCtaText": "Reserve your seat",
                    "primaryCtaAnchor": "cta-banner",
                    "backgroundImageUrl": _SPEAKER_SPOTLIGHT_HERO_IMAGE,
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "trusted_by",
                {
                    "layout": "logo_grid",
                    "title": "Teams in the room",
                    "titleStyle": "uppercase",
                    "logos": [
                        {"name": "Superops", "url": ""},
                        {"name": "Zomentum", "url": ""},
                        {"name": "Whatfix", "url": ""},
                        {"name": "Rocketlane", "url": ""},
                        {"name": "Factors.ai", "url": ""},
                        {"name": "Gong", "url": ""},
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "layout": "two_column",
                    "title": "About the session",
                    "titleStyle": "uppercase",
                    "body": (
                        "Most teams treat event sponsorship as brand awareness — "
                        "but the best sponsors turn sessions into pipeline. "
                        "In this talk, you'll learn a practical framework for "
                        "measuring booth and session ROI before, during, and after the event."
                    ),
                    "sideImageUrl": _SPEAKER_SPOTLIGHT_STAGE_IMAGE,
                    "items": [
                        {
                            "title": "How to align sponsorship goals with revenue targets",
                            "body": "",
                        },
                        {
                            "title": "Playbooks for pre-event, on-site, and follow-up motions",
                            "body": "",
                        },
                        {
                            "title": "Real examples from SaaS teams who 3× pipeline from events",
                            "body": "",
                        },
                        {
                            "title": "Templates you can use at your next conference",
                            "body": "",
                        },
                    ],
                },
            ),
            (
                "speakers",
                {
                    "layout": "card_grid",
                    "title": "Meet the speaker",
                    "titleStyle": "uppercase",
                    "panelTint": "#F3EFFF",
                    "items": [
                        {
                            "name": "Mathi Ganesh",
                            "title": "Co-founder & CEO",
                            "company": "Pana",
                            "bio": (
                                "Mathi helps GTM teams turn events into measurable pipeline. "
                                "Before Pana, he led event-led growth at two SaaS unicorns and "
                                "advised dozens of marketing teams on sponsorship ROI."
                            ),
                            "photo_url": _SPEAKER_SPOTLIGHT_HERO_IMAGE,
                            "linkedin_url": "",
                            "twitter_url": "",
                        },
                    ],
                },
            ),
            (
                "cta_banner",
                {
                    "layout": "dual_action_cards",
                    "panelTint": "#F3EFFF",
                    "leftHeadline": "Reserve your seat",
                    "leftSubheadline": "Seats are limited. Don't miss out!",
                    "leftButtonText": "Reserve seat",
                    "leftButtonAnchor": "cta-banner",
                    "rightHeadline": "Meet the speaker",
                    "rightSubheadline": "Book a 1:1 discussion after the session.",
                    "rightButtonText": "Book a meeting",
                    "rightButtonAnchor": "speakers",
                },
            ),
            (
                "giveaways",
                {
                    "layout": "countdown_banner",
                    "title": "Session drawing closes soon",
                    "subtitle": "Attend the talk to enter — winners announced on stage.",
                    "ctaLabel": "Reserve your seat",
                    "ctaAnchor": "cta-banner",
                    "endsAt": "2027-03-18T14:00:00+05:30",
                    "items": [
                        {
                            "name": "iPad Air",
                            "description": "Grand prize for session attendees.",
                            "image_url": _PRIZE_IPAD_IMAGE,
                            "winner_label": "1 Winner",
                        },
                        {
                            "name": "AirPods Pro",
                            "description": "Daily drawing after the talk.",
                            "image_url": _PRIZE_AIRPODS_IMAGE,
                            "winner_label": "2 Winners",
                        },
                        {
                            "name": "Amazon gift card",
                            "description": "$100 gift card for participants.",
                            "image_url": _PRIZE_GIFT_CARD_IMAGE,
                            "winner_label": "5 Winners",
                        },
                    ],
                },
            ),
            (
                "faq",
                {
                    "layout": "two_column",
                    "title": "Session questions",
                    "subtitle": "Pick a question — the answer stays on the right.",
                    "items": [
                        {
                            "question": "Do I need a conference pass?",
                            "answer": "Yes. This session is part of SaaSBOOMi 2027. Reserve your seat here so we can hold a chair on the main stage.",
                        },
                        {
                            "question": "Will there be a recording?",
                            "answer": "A recap deck goes out to everyone who reserved. The live Q&A is in-person only.",
                        },
                        {
                            "question": "Can I meet Mathi after?",
                            "answer": "Yes — use the “Meet the speaker” card above to book a 1:1 after the session.",
                        },
                    ],
                },
            ),
            (
                "metrics_footer",
                {
                    "layout": "number_row",
                    "title": "",
                    "items": [
                        {"icon": "users", "value": "420", "label": "Seats in the room"},
                        {"icon": "zap", "value": "45m", "label": "Session length"},
                        {"icon": "chart", "value": "3×", "label": "Pipeline vs typical sponsor talk"},
                        {"icon": "zap", "value": "8", "label": "Prizes drawn on stage"},
                    ],
                },
            ),
        ],
        "theme": {"accent_hex": "#5D3FD3", "page_bg": "#ffffff"},
    },
    "product_launch_hub": {
        "name": "Product Launch Hub",
        "description": (
            "Product launch landing — cream hero, problem & solution, live demos, "
            "how-to-enter giveaway, featured quote, demo form, and stat cards."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_PRODUCT_LAUNCH_HUB,
                    "layout": "logo_left_menu_right",
                    "variant": "light",
                    "overlap_next": False,
                    "backgroundColor": "#FBF9F7",
                    "text_color": "#1A1A1A",
                    "cta_color": "#F97316",
                },
            ),
            (
                "hero",
                {
                    "layout": "split_image_right",
                    "variant": "solid",
                    "solidColor": "#FBF9F7",
                    "showBadge": True,
                    "badgeText": "Launching at SaaSBOOMi 2027",
                    "headline": "Introducing Event Campaign Hub",
                    "subheadline": (
                        "The first end-to-end platform built for sponsors to generate "
                        "pipeline and prove event ROI."
                    ),
                    "primaryCtaText": "Get early access",
                    "primaryCtaAnchor": "schedule",
                    "secondaryCtaText": "See it in action",
                    "secondaryCtaAnchor": "the-solution",
                    "backgroundImageUrl": _PRODUCT_HUB_HERO_IMAGE,
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "trusted_by",
                {
                    "layout": "quote_plus_logos",
                    "title": "Early design partners",
                    "quote": "We finally have one place to run the campaign and prove the pipeline.",
                    "subtitle": "Marketing and revenue teams on the launch waitlist.",
                    "logos": [
                        {"name": "Superops", "url": ""},
                        {"name": "Zomentum", "url": ""},
                        {"name": "Whatfix", "url": ""},
                        {"name": "Rocketlane", "url": ""},
                        {"name": "Factors.ai", "url": ""},
                        {"name": "Gong", "url": ""},
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "the-problem",
                    "layout": "icon_grid",
                    "eyebrow": "The problem",
                    "title": "Sponsors invest thousands in events but struggle to prove ROI.",
                    "titleStyle": "uppercase",
                    "iconStyle": "accent",
                    "items": [
                        {
                            "icon": "chart",
                            "title": "No clear attribution from events",
                            "body": "",
                        },
                        {
                            "icon": "users",
                            "title": "Manual lead capture slows follow-up",
                            "body": "",
                        },
                        {
                            "icon": "target",
                            "title": "Hard to prove pipeline impact",
                            "body": "",
                        },
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "the-solution",
                    "layout": "icon_grid",
                    "eyebrow": "The solution",
                    "title": "Event Campaign Hub",
                    "subtitle": (
                        "Everything you need before, during, and after the event to "
                        "generate pipeline and prove revenue impact."
                    ),
                    "titleStyle": "uppercase",
                    "iconStyle": "accent",
                    "items": [
                        {
                            "icon": "zap",
                            "title": "Campaign landing pages",
                            "body": "",
                        },
                        {
                            "icon": "users",
                            "title": "Meeting & demo scheduling",
                            "body": "",
                        },
                        {
                            "icon": "target",
                            "title": "QR & lead capture",
                            "body": "",
                        },
                        {
                            "icon": "chart",
                            "title": "Pipeline & revenue attribution",
                            "body": "",
                        },
                    ],
                },
            ),
            (
                "schedule",
                {
                    "layout": "demo_slot_cards",
                    "title": "Live demo schedule",
                    "titleStyle": "uppercase",
                    "subtitle": "See Event Campaign Hub in action at our private demo room.",
                    "footerCtaLabel": "View full demo agenda",
                    "footerCtaAnchor": "schedule",
                    "items": [
                        {"time": "11:00 AM", "title": "Private demo room", "ctaLabel": "Reserve"},
                        {"time": "12:30 PM", "title": "Private demo room", "ctaLabel": "Reserve"},
                        {"time": "2:00 PM", "title": "Private demo room", "ctaLabel": "Reserve"},
                        {"time": "3:30 PM", "title": "Private demo room", "ctaLabel": "Reserve"},
                    ],
                },
            ),
            (
                "giveaways",
                {
                    "layout": "rules_plus_cta",
                    "title": "How to get early access — and enter the drawing",
                    "subtitle": "Three steps. Takes under two minutes.",
                    "ctaLabel": "Reserve a demo slot",
                    "ctaAnchor": "schedule",
                    "items": [
                        {
                            "name": "Reserve a live demo",
                            "description": "Pick a time in the private demo room. That’s your entry.",
                        },
                        {
                            "name": "See Event Campaign Hub",
                            "description": "A 15-minute walkthrough of landing pages, QR capture, and attribution.",
                        },
                        {
                            "name": "You’re in the drawing",
                            "description": "iPhone, iPad, Watch, and gift cards — announced at close of day two.",
                        },
                    ],
                },
            ),
            (
                "testimonials",
                {
                    "layout": "single_quote",
                    "heading": "From the waitlist",
                    "subheading": "What design partners said after the first walkthrough.",
                    "items": [
                        {
                            "quote": "We stopped stitching five tools together. The launch page, the demo calendar, and the follow-up live in one hub.",
                            "author": "Priya Sharma",
                            "role": "VP Marketing, Northwind",
                            "company": "Northwind",
                        },
                        {
                            "quote": "The attribution view is what we show finance. Not a spreadsheet — a pipeline number.",
                            "author": "Arjun Mehta",
                            "role": "Head of Growth, Contoso",
                            "company": "Contoso",
                        },
                    ],
                },
            ),
            (
                "book_demo",
                {
                    "layout": "form_card",
                    "title": "Get early access",
                    "subtitle": "See Event Campaign Hub in a 20-minute walkthrough.",
                    "bullets": [
                        "Campaign pages in one place",
                        "Demo scheduling on the floor",
                        "Pipeline attribution after the show",
                    ],
                    "form_id": None,
                    "submitLabel": "Request access",
                },
            ),
            (
                "metrics_footer",
                {
                    "layout": "metric_cards",
                    "title": "Launch numbers",
                    "subtitle": "What we measured with design partners last year.",
                    "items": [
                        {"icon": "zap", "value": "18", "label": "Private demos a day"},
                        {"icon": "users", "value": "92%", "label": "Showed up to their slot"},
                        {"icon": "trending", "value": "3.4×", "label": "Pipeline vs last launch"},
                        {"icon": "target", "value": "11d", "label": "Median time to first deal"},
                    ],
                },
            ),
        ],
        "theme": {"accent_hex": "#F97316", "page_bg": "#FBF9F7"},
    },
    "giveaway_focused": {
        "name": "Giveaway Focused",
        "description": (
            "Prize-first landing — pink hero, how-to-win steps, prize cards, "
            "sidebar demo form, wayfinding cards, and a highlight scoreboard."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_GIVEAWAY_FOCUSED,
                    "layout": "logo_left_menu_right",
                    "variant": "light",
                    "overlap_next": False,
                    "backgroundColor": "#FFFFFF",
                    "text_color": "#1A1A1A",
                    "cta_color": "#D63384",
                },
            ),
            (
                "hero",
                {
                    "layout": "split_image_right",
                    "variant": "solid",
                    "solidColor": "#FFF0F5",
                    "showBadge": True,
                    "badgeText": "Win big at SaaSBOOMi 2027",
                    "headline": "Get a chance to Win iPhone or iPad!",
                    "subheadline": (
                        "Book a demo, visit our booth and unlock exciting giveaways."
                    ),
                    "primaryCtaText": "Book a Demo",
                    "primaryCtaAnchor": "book-demo",
                    "secondaryCtaText": "Visit Booth #B12",
                    "secondaryCtaAnchor": "booth",
                    "backgroundImageUrl": _GIVEAWAY_FOCUSED_HERO_IMAGE,
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "trusted_by",
                {
                    "layout": "logo_loop",
                    "title": "Brands in this year’s drawing",
                    "titleStyle": "uppercase",
                    "logos": [
                        {"name": "Superops", "url": ""},
                        {"name": "Zomentum", "url": ""},
                        {"name": "Whatfix", "url": ""},
                        {"name": "Rocketlane", "url": ""},
                        {"name": "Factors.ai", "url": ""},
                        {"name": "Gong", "url": ""},
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "how-to-win",
                    "layout": "how_to_win",
                    "title": "How to win",
                    "titleStyle": "uppercase",
                    "panelTint": "#FFF0F5",
                    "items": [
                        {
                            "title": "Book a Demo",
                            "body": "Schedule a demo with our experts",
                        },
                        {
                            "title": "Visit Booth #B12",
                            "body": "Come say hi and scan our QR",
                        },
                        {
                            "title": "Win Amazing Prizes",
                            "body": "Winners announced every day!",
                        },
                    ],
                },
            ),
            (
                "giveaways",
                {
                    "layout": "prize_showcase",
                    "title": "Amazing prizes await you!",
                    "subtitle": "Complete the steps above for your chance to win.",
                    "items": [
                        {
                            "name": "iPhone 15 Pro",
                            "description": "",
                            "image_url": _PRIZE_IPHONE_IMAGE,
                            "winner_label": "1 Winner",
                        },
                        {
                            "name": "iPad Air",
                            "description": "",
                            "image_url": _PRIZE_IPAD_IMAGE,
                            "winner_label": "1 Winner",
                        },
                        {
                            "name": "Apple Watch",
                            "description": "",
                            "image_url": _PRIZE_WATCH_IMAGE,
                            "winner_label": "2 Winners",
                        },
                        {
                            "name": "AirPods Pro",
                            "description": "",
                            "image_url": _PRIZE_AIRPODS_IMAGE,
                            "winner_label": "3 Winners",
                        },
                        {
                            "name": "Amazon gift card",
                            "description": "",
                            "image_url": _PRIZE_GIFT_CARD_IMAGE,
                            "winner_label": "5 Winners",
                        },
                    ],
                },
            ),
            (
                "book_demo",
                {
                    "layout": "sticky_sidebar_form",
                    "title": "Book a demo to enter",
                    "subtitle": "See Pana Outbound ROI Platform in action — that’s your ticket into the drawing.",
                    "bullets": [
                        "15-minute product walkthrough",
                        "Automatic giveaway entry",
                        "Follow-up the same week",
                    ],
                    "form_id": None,
                    "submitLabel": "Book my demo",
                },
            ),
            (
                "booth",
                {
                    "layout": "checklist_cards",
                    "title": "How to find us",
                    "subtitle": "Three cues so you don’t miss the pink booth.",
                    "boothNumber": "B12",
                    "hall": "Hall A",
                    "directions": (
                        "Booth #B12, Hall A. Near the main entrance, "
                        "next to the registration desk."
                    ),
                    "checklist": [
                        {
                            "label": "Look for the Pana pink",
                            "value": "Bright pink booth branding",
                        },
                        {
                            "label": "Hall A, Booth B12",
                            "value": "Next to the registration desk",
                        },
                        {
                            "label": "Scan to enter",
                            "value": "QR on the front counter",
                        },
                    ],
                },
            ),
            (
                "metrics_footer",
                {
                    "layout": "split_highlight",
                    "title": "Last year’s drawing",
                    "subtitle": "What happened when teams booked a demo and scanned in.",
                    "items": [
                        {"icon": "zap", "value": "1,180", "label": "Entries scanned"},
                        {"icon": "users", "value": "64%", "label": "Also booked a demo"},
                        {"icon": "zap", "value": "12", "label": "Daily prize draws"},
                        {"icon": "trending", "value": "28%", "label": "Converted after the show"},
                    ],
                },
            ),
        ],
        "theme": {"accent_hex": "#D63384", "page_bg": "#ffffff"},
    },
    "conference_summit": {
        "name": "Conference / Summit",
        "description": (
            "Full conference landing — dark hero, story + reasons, community stats, "
            "sponsors, keynote stage, agenda, awards, open FAQ, and countdown register."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_CONFERENCE_SUMMIT,
                    "layout": "logo_left_menu_right",
                    "variant": "dark",
                    "overlap_next": False,
                    "backgroundColor": "#0A0A12",
                    "text_color": "#FFFFFF",
                    "cta_color": "#6366F1",
                },
            ),
            (
                "hero",
                {
                    "layout": "split_image_right",
                    "variant": "solid",
                    "solidColor": "#0A0A12",
                    "showBadge": False,
                    "headline": "SaaSBOOMi 2027",
                    "subheadline": "India's largest SaaS community conference",
                    "sessionDate": "March 18 – 20, 2027",
                    "sessionLocation": "Chennai Trade Centre, Chennai, India",
                    "primaryCtaText": "Register now",
                    "primaryCtaAnchor": "registration",
                    "secondaryCtaText": "View agenda",
                    "secondaryCtaAnchor": "schedule",
                    "backgroundImageUrl": _CONFERENCE_SUMMIT_HERO_IMAGE,
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "why-attend",
                    "layout": "two_column",
                    "title": "Three days that change how you run GTM",
                    "subtitle": "India’s largest SaaS community — built for operators, not spectators.",
                    "body": "Keynotes in the morning, workshops in the afternoon, and a floor of teams who actually ship. Leave with playbooks, partners, and a calendar of follow-ups.",
                    "iconStyle": "accent",
                    "items": [
                        {
                            "icon": "users",
                            "title": "Learn from experts",
                            "body": "Insights from founders and GTM leaders shaping SaaS in India.",
                        },
                        {
                            "icon": "target",
                            "title": "Meet & network",
                            "body": "Connect with 3,000+ operators, investors, and partners.",
                        },
                        {
                            "icon": "zap",
                            "title": "Discover tools",
                            "body": "Explore the latest platforms powering modern revenue teams.",
                        },
                        {
                            "icon": "chart",
                            "title": "Grow your pipeline",
                            "body": "Leave with playbooks you can apply to your next quarter.",
                        },
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "community-stats",
                    "layout": "stats_plus_copy",
                    "title": "Community stats",
                    "titleStyle": "uppercase",
                    "items": [
                        {"stat": "3,000+", "title": "Attendees"},
                        {"stat": "500+", "title": "Companies"},
                        {"stat": "120+", "title": "Speakers"},
                        {"stat": "50+", "title": "Sessions"},
                        {"stat": "200+", "title": "Sponsors"},
                    ],
                },
            ),
            (
                "trusted_by",
                {
                    "_anchor_id": "sponsors",
                    "layout": "logo_grid",
                    "title": "Meet 200+ companies",
                    "titleStyle": "uppercase",
                    "logos": [
                        {"name": "AWS", "url": ""},
                        {"name": "Salesforce", "url": ""},
                        {"name": "Freshworks", "url": ""},
                        {"name": "Zoho", "url": ""},
                        {"name": "HubSpot", "url": ""},
                        {"name": "Superops", "url": ""},
                        {"name": "Whatfix", "url": ""},
                        {"name": "Rocketlane", "url": ""},
                    ],
                },
            ),
            (
                "speakers",
                {
                    "layout": "featured_keynote",
                    "title": "Featured speakers",
                    "subtitle": "Click a speaker to put them on stage.",
                    "titleStyle": "uppercase",
                    "items": [
                        {
                            "name": "Priya Sharma",
                            "title": "CEO",
                            "company": "Northwind SaaS",
                            "photo_url": "",
                        },
                        {
                            "name": "Arjun Mehta",
                            "title": "VP Growth",
                            "company": "Contoso",
                            "photo_url": "",
                        },
                        {
                            "name": "Sarah Chen",
                            "title": "CMO",
                            "company": "Fabrikam",
                            "photo_url": "",
                        },
                        {
                            "name": "David Okonkwo",
                            "title": "Founder",
                            "company": "Tailspin",
                            "photo_url": "",
                        },
                    ],
                },
            ),
            (
                "schedule",
                {
                    "layout": "agenda_overview",
                    "title": "Agenda overview",
                    "titleStyle": "uppercase",
                    "days": [
                        {"key": "1", "label": "Day 1"},
                        {"key": "2", "label": "Day 2"},
                        {"key": "3", "label": "Day 3"},
                    ],
                    "items": [
                        {
                            "time": "09:00 AM",
                            "title": "Opening keynote",
                            "description": "State of SaaS in India — trends and opportunities.",
                            "day": "1",
                        },
                        {
                            "time": "11:00 AM",
                            "title": "GTM fireside chat",
                            "description": "How top teams scale pipeline from events.",
                            "day": "1",
                        },
                        {
                            "time": "02:00 PM",
                            "title": "Product showcase",
                            "description": "Live demos from leading SaaS platforms.",
                            "day": "1",
                        },
                        {
                            "time": "10:00 AM",
                            "title": "Workshop track",
                            "description": "Hands-on sessions for marketing and sales leaders.",
                            "day": "2",
                        },
                        {
                            "time": "04:00 PM",
                            "title": "Networking mixer",
                            "description": "Meet sponsors, speakers, and fellow attendees.",
                            "day": "2",
                        },
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "awards",
                    "layout": "icon_grid",
                    "title": "Awards & recognition",
                    "titleStyle": "uppercase",
                    "iconStyle": "accent",
                    "items": [
                        {"icon": "zap", "title": "Best SaaS community event in India"},
                        {"icon": "users", "title": "4.9/5 attendee satisfaction rating"},
                        {"icon": "chart", "title": "Featured in Economic Times & Inc42"},
                        {"icon": "target", "title": "500+ companies represented annually"},
                    ],
                },
            ),
            (
                "resources",
                {
                    "layout": "featured_resource",
                    "title": "Past event highlights",
                    "titleStyle": "uppercase",
                    "videoLabel": "2026 highlights",
                    "footerCtaLabel": "View photo gallery",
                    "footerCtaAnchor": "highlights",
                    "sideImageUrl": _CONFERENCE_SUMMIT_HERO_IMAGE,
                    "items": [
                        {"stat": "2,800+", "title": "Attendees"},
                        {"stat": "450+", "title": "Companies"},
                        {"stat": "100+", "title": "Speakers"},
                        {"stat": "98%", "title": "Satisfaction rate"},
                    ],
                },
            ),
            (
                "book_demo",
                {
                    "_anchor_id": "registration",
                    "layout": "form_card",
                    "title": "Register for SaaSBOOMi 2027",
                    "subtitle": "Secure your spot at India's largest SaaS community conference.",
                },
            ),
            (
                "faq",
                {
                    "layout": "compact_list",
                    "title": "Frequently asked questions",
                    "subtitle": "Answers stay open so you can scan them on the way to register.",
                    "items": [
                        {
                            "question": "Where is the venue?",
                            "answer": "Chennai Trade Centre, Chennai, India. Full address and map are on the venue section.",
                        },
                        {
                            "question": "What's included in registration?",
                            "answer": "Access to all keynotes, sessions, networking events, and the sponsor expo hall.",
                        },
                        {
                            "question": "Can I transfer my ticket?",
                            "answer": "Yes — contact support up to 7 days before the event to transfer your pass.",
                        },
                        {
                            "question": "Is there a group rate?",
                            "answer": "Teams of five or more can email us for a group invoice and reserved seating.",
                        },
                    ],
                },
            ),
            (
                "metrics_footer",
                {
                    "layout": "number_row",
                    "items": [
                        {"icon": "users", "value": "3,000+", "label": "Attendees"},
                        {"icon": "building", "value": "500+", "label": "Companies"},
                        {"icon": "zap", "value": "50+", "label": "Sessions"},
                        {"icon": "target", "value": "200+", "label": "Sponsors"},
                    ],
                },
            ),
            (
                "cta_banner",
                {
                    "layout": "countdown_register",
                    "headline": "Early bird tickets ending soon!",
                    "subheadline": "Save up to 30% when you register before tickets sell out.",
                    "buttonText": "Register now",
                    "buttonAnchor": "registration",
                },
            ),
        ],
        "theme": {"accent_hex": "#6366F1", "page_bg": "#ffffff"},
    },
    "executive_dinner": {
        "name": "Executive dinner / Roundtable",
        "description": (
            "Exclusive dinner landing — forest hero, audience stats, discussion topics, "
            "guest portraits, benefits, quotes, venue photo, FAQ, and invitation form."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_EXECUTIVE_DINNER,
                    "layout": "logo_left_menu_right",
                    "variant": "dark",
                    "overlap_next": True,
                    "backgroundColor": "#0D2818",
                    "text_color": "#FFFFFF",
                    "cta_color": "#2D6A4F",
                },
            ),
            (
                "hero",
                {
                    "layout": "full_bleed_image",
                    "variant": "image",
                    "showBadge": False,
                    "headline": "CIO Leaders Dinner",
                    "subheadline": "Connect. Collaborate. Lead.",
                    "body": (
                        "An exclusive evening for senior technology leaders to share "
                        "insights, build relationships, and explore what's next."
                    ),
                    "sessionDate": "Thursday, 15 May 2027 · 7:00 PM",
                    "sessionLocation": "The Leela Palace, Chennai",
                    "primaryCtaText": "Request an invitation",
                    "primaryCtaAnchor": "registration",
                    "secondaryCtaText": "",
                    "backgroundImageUrl": _EXECUTIVE_DINNER_HERO_IMAGE,
                    "overlayColor": "#0D2818",
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "who-should-attend",
                    "layout": "stats_plus_copy",
                    "title": "Who should attend",
                    "subtitle": "A small table. Senior operators only.",
                    "body": "Invitations are reviewed so every seat is a peer — CIOs, CTOs, and heads of engineering who can talk shop without a pitch.",
                    "iconStyle": "accent",
                    "items": [
                        {"stat": "CIO", "title": "CIOs / CTOs", "body": "Enterprise technology leaders"},
                        {"stat": "IT", "title": "Heads of IT", "body": "Operators who own the stack"},
                        {"stat": "VP", "title": "VP Engineering", "body": "Builders at scale"},
                        {"stat": "C-1", "title": "Tech leaders", "body": "Direct reports to the C-suite"},
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "topics",
                    "layout": "icon_grid",
                    "title": "Discussion topics",
                    "titleStyle": "uppercase",
                    "items": [
                        {"title": "AI & automation in enterprise IT"},
                        {"title": "Security & compliance at scale"},
                        {"title": "Cloud cost optimisation"},
                        {"title": "Building high-performing tech teams"},
                    ],
                },
            ),
            (
                "speakers",
                {
                    "_anchor_id": "guests",
                    "layout": "horizontal_scroll",
                    "title": "Featured guests",
                    "subtitle": "Leaders at the table this sitting.",
                    "titleStyle": "uppercase",
                    "items": [
                        {
                            "name": "Priya Sharma",
                            "title": "CIO",
                            "company": "Northwind Corp",
                            "photo_url": "",
                        },
                        {
                            "name": "Arjun Mehta",
                            "title": "CTO",
                            "company": "Contoso",
                            "photo_url": "",
                        },
                        {
                            "name": "Sarah Chen",
                            "title": "VP Engineering",
                            "company": "Fabrikam",
                            "photo_url": "",
                        },
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "why-attend",
                    "layout": "two_column",
                    "title": "Why attend?",
                    "titleStyle": "uppercase",
                    "panelTint": "#1B4332",
                    "backgroundImageUrl": _EXECUTIVE_DINNER_PANEL_IMAGE,
                    "items": [
                        {"title": "Peer-to-peer networking with senior leaders"},
                        {"title": "Curated roundtable discussions"},
                        {"title": "Fine-dining experience"},
                        {"title": "Actionable insights you can apply immediately"},
                    ],
                },
            ),
            (
                "resources",
                {
                    "layout": "featured_resource",
                    "title": "Past dinner highlights",
                    "titleStyle": "uppercase",
                    "subtitle": "Watch how our previous dinners brought leaders together.",
                    "videoLabel": "2026 dinner recap",
                    "footerCtaLabel": "View gallery",
                    "footerCtaAnchor": "highlights",
                    "sideImageUrl": _EXECUTIVE_DINNER_PANEL_IMAGE,
                    "items": [
                        {"stat": "25+", "title": "Leaders per dinner"},
                        {"stat": "350+", "title": "Alumni network"},
                        {"stat": "12", "title": "Cities hosted"},
                        {"stat": "98%", "title": "Would attend again"},
                    ],
                },
            ),
            (
                "venue",
                {
                    "_anchor_id": "venue",
                    "layout": "details_with_photo",
                    "title": "Venue",
                    "titleStyle": "uppercase",
                    "subtitle": "The Leela Palace Chennai",
                    "address": "The Leela Palace Chennai, Adyar Sea Face, MRC Nagar, Chennai 600028, India",
                    "cta_label": "View on map",
                    "image_url": _EXECUTIVE_DINNER_VENUE_IMAGE,
                },
            ),
            (
                "testimonials",
                {
                    "layout": "logo_quote_grid",
                    "heading": "From previous sittings",
                    "subheading": "What guests took back to their teams.",
                    "items": [
                        {
                            "quote": "The best two hours I’ve spent with peers all year — no pitch, just the problems we actually have.",
                            "author": "Priya Sharma",
                            "role": "CIO, Northwind Corp",
                            "company": "Northwind",
                        },
                        {
                            "quote": "Left with three operators I still text. The table was curated, not crowded.",
                            "author": "Arjun Mehta",
                            "role": "CTO, Contoso",
                            "company": "Contoso",
                        },
                    ],
                },
            ),
            (
                "faq",
                {
                    "layout": "accordion",
                    "title": "Invitation details",
                    "subtitle": "This is not an open registration.",
                    "items": [
                        {
                            "question": "How are seats allocated?",
                            "answer": "We review each request for seniority and mix. You’ll hear back within five business days.",
                        },
                        {
                            "question": "Can I bring a plus-one?",
                            "answer": "The table is named. If a peer on your team should join, submit a second request so we can keep the mix even.",
                        },
                        {
                            "question": "Is there a presentation?",
                            "answer": "No keynote. A short prompt, then discussion. Devices stay down during dinner.",
                        },
                    ],
                },
            ),
            (
                "book_demo",
                {
                    "_anchor_id": "registration",
                    "layout": "form_card",
                    "title": "Request an invitation",
                    "subtitle": "Seats are limited. Apply to join.",
                    "footerNote": "Invitations are subject to review.",
                },
            ),
        ],
        "theme": {"accent_hex": "#2D6A4F", "page_bg": "#ffffff"},
    },
    "workshop_training": {
        "name": "Workshop / Training",
        "description": (
            "Hands-on workshop landing — blue hero, learning outcomes, trainer, "
            "curriculum, takeaways, limited-seats CTA, open FAQ, and registration."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_WORKSHOP_TRAINING,
                    "layout": "logo_left_menu_right",
                    "variant": "light",
                    "overlap_next": False,
                    "backgroundColor": "#ffffff",
                    "text_color": "#1A1A1A",
                    "cta_color": "#0052CC",
                },
            ),
            (
                "hero",
                {
                    "layout": "split_image_right",
                    "variant": "solid",
                    "solidColor": "#F0F7FF",
                    "showBadge": False,
                    "headline": "Master Event ROI",
                    "subheadline": "Hands-on Workshop",
                    "body": (
                        "A practical workshop to help you measure and maximize "
                        "the ROI from your events."
                    ),
                    "sessionDate": "June 15, 2027",
                    "sessionTime": "9:30 AM – 5:00 PM",
                    "sessionLocation": "Chennai, India",
                    "primaryCtaText": "Reserve your seat",
                    "primaryCtaAnchor": "registration",
                    "secondaryCtaText": "Download brochure",
                    "secondaryCtaAnchor": "resources",
                    "backgroundImageUrl": _WORKSHOP_TRAINING_HERO_IMAGE,
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "learn",
                    "layout": "icon_grid",
                    "title": "What you'll learn",
                    "titleStyle": "uppercase",
                    "panelTint": "#F0F7FF",
                    "items": [
                        {"title": "Measure event impact"},
                        {"title": "Prove event ROI"},
                        {"title": "Track & attribute pipeline"},
                        {"title": "Optimize future events"},
                    ],
                },
            ),
            (
                "speakers",
                {
                    "_anchor_id": "trainer",
                    "layout": "card_grid",
                    "title": "Trainer",
                    "titleStyle": "uppercase",
                    "panelTint": "#F0F7FF",
                    "items": [
                        {
                            "name": "Mathi Ganesh",
                            "title": "Founder & CEO",
                            "company": "Pana",
                            "bio": (
                                "15+ years in SaaS marketing and event strategy. "
                                "Has helped 500+ companies measure over $100M in event pipeline."
                            ),
                            "linkedin_url": "",
                            "photo_url": "",
                        },
                    ],
                },
            ),
            (
                "schedule",
                {
                    "_anchor_id": "curriculum",
                    "layout": "curriculum_list",
                    "title": "Workshop curriculum",
                    "titleStyle": "uppercase",
                    "items": [
                        {"time": "09:30 AM", "title": "Welcome & introduction"},
                        {"time": "10:00 AM", "title": "Session 1: Event ROI framework"},
                        {"time": "11:30 AM", "title": "Session 2: Tools & tracking"},
                        {"time": "01:00 PM", "title": "Lunch & networking"},
                        {"time": "02:00 PM", "title": "Session 3: Analysis & attribution"},
                        {"time": "03:30 PM", "title": "Session 4: Optimization playbook"},
                        {"time": "05:00 PM", "title": "Q&A & wrap-up"},
                    ],
                },
            ),
            (
                "resources",
                {
                    "_anchor_id": "resources",
                    "layout": "deliverables_grid",
                    "title": "You will get",
                    "titleStyle": "uppercase",
                    "panelTint": "#EEF4FF",
                    "items": [
                        {"icon": "workbook", "title": "Workshop workbook", "description": ""},
                        {"icon": "templates", "title": "Event ROI templates", "description": ""},
                        {"icon": "tools", "title": "Tools & resources", "description": ""},
                        {"icon": "certificate", "title": "Certificate of completion", "description": ""},
                    ],
                },
            ),
            (
                "cta_banner",
                {
                    "layout": "full_width_band",
                    "headline": "Limited to 50 seats only!",
                    "subheadline": "Get personalized attention and hands-on help.",
                    "buttonText": "Reserve your seat",
                    "buttonAnchor": "registration",
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "impact",
                    "layout": "stats_plus_copy",
                    "title": "Past workshop impact",
                    "titleStyle": "uppercase",
                    "subtitle": "Companies achieved results with our workshops.",
                    "footerCtaLabel": "View testimonials",
                    "footerCtaAnchor": "impact",
                    "items": [
                        {"stat": "98%", "title": "Found it valuable"},
                        {"stat": "4.8/5", "title": "Average rating"},
                        {"stat": "40+", "title": "Workshops done"},
                    ],
                },
            ),
            (
                "faq",
                {
                    "layout": "compact_list",
                    "title": "Workshop details",
                    "subtitle": "Everything you need before you reserve a seat.",
                    "items": [
                        {
                            "question": "Who is this for?",
                            "answer": "Event, marketing, and RevOps leads who own booth or conference ROI and want a working playbook by Friday.",
                        },
                        {
                            "question": "What’s the format?",
                            "answer": "One day, four working sessions, laptop required. You leave with templates filled in for your next event.",
                        },
                        {
                            "question": "Is lunch included?",
                            "answer": "Yes — lunch and coffee are included. Dietary notes can be added when you reserve.",
                        },
                    ],
                },
            ),
            (
                "book_demo",
                {
                    "_anchor_id": "registration",
                    "layout": "form_card",
                    "title": "Reserve your seat",
                    "subtitle": "Secure your spot in this hands-on workshop.",
                },
            ),
        ],
        "theme": {"accent_hex": "#0052CC", "page_bg": "#ffffff"},
    },
    "community_meetup": {
        "name": "Community meetup",
        "description": (
            "Warm orange meetup landing — peach hero, audience row, agenda, "
            "community quote, photo highlights, venue map, open FAQ, and RSVP."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_COMMUNITY_MEETUP,
                    "layout": "logo_left_menu_right",
                    "variant": "light",
                    "overlap_next": False,
                    "backgroundColor": "#ffffff",
                    "text_color": "#1A1A1A",
                    "cta_color": "#FF5722",
                },
            ),
            (
                "hero",
                {
                    "layout": "split_image_right",
                    "variant": "solid",
                    "solidColor": "#FFF5F2",
                    "showBadge": False,
                    "headline": "Chennai SaaS Meetup",
                    "subheadline": "Learn. Share. Grow together.",
                    "body": (
                        "Join local SaaS founders, builders, and enthusiasts for an "
                        "evening of conversations and connections."
                    ),
                    "sessionDate": "June 25, 2027",
                    "sessionTime": "6:00 PM – 9:00 PM",
                    "sessionLocation": "Chennai, India",
                    "primaryCtaText": "RSVP now",
                    "primaryCtaAnchor": "registration",
                    "secondaryCtaText": "",
                    "backgroundImageUrl": _COMMUNITY_MEETUP_HERO_IMAGE,
                    "contentAlign": "left",
                    "minHeight": "large",
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "audience",
                    "layout": "icon_grid",
                    "title": "Who is it for?",
                    "iconStyle": "accent",
                    "items": [
                        {"icon": "rocket", "title": "Founders", "body": "Share what you're building and hear what others are shipping."},
                        {"icon": "layers", "title": "Product people", "body": "Swap notes on discovery, roadmap, and what actually lands."},
                        {"icon": "target", "title": "Marketers", "body": "Talk growth, positioning, and campaigns with local operators."},
                        {"icon": "briefcase", "title": "Operators", "body": "Meet people running the unglamorous work that keeps SaaS moving."},
                        {"icon": "users", "title": "Anyone in SaaS", "body": "New to the scene or just visiting Chennai — you're welcome."},
                    ],
                },
            ),
            (
                "schedule",
                {
                    "_anchor_id": "agenda",
                    "layout": "meetup_agenda",
                    "title": "Agenda",
                    "titleStyle": "uppercase",
                    "items": [
                        {"time": "6:00 PM", "title": "Check-in & networking"},
                        {"time": "6:30 PM", "title": "Community spotlight"},
                        {"time": "7:00 PM", "title": "Panel discussion"},
                        {"time": "8:00 PM", "title": "Open mic & networking"},
                        {"time": "9:00 PM", "title": "Event wrap-up"},
                    ],
                },
            ),
            (
                "testimonials",
                {
                    "_anchor_id": "community-love",
                    "layout": "single_quote",
                    "heading": "Community love",
                    "panelTint": "#FFF5F2",
                    "items": [
                        {
                            "quote": (
                                "The best place to meet amazing founders "
                                "and share real experiences."
                            ),
                            "author": "Arjun R.",
                            "role": "Founder",
                            "photo_url": "",
                        },
                    ],
                },
            ),
            (
                "resources",
                {
                    "_anchor_id": "highlights",
                    "layout": "featured_resource",
                    "title": "Past meetup highlights",
                    "titleStyle": "uppercase",
                    "panelTint": "#FFFBF8",
                    "footerCtaLabel": "View photos",
                    "footerCtaAnchor": "highlights",
                    "galleryImages": [
                        _COMMUNITY_MEETUP_GALLERY_1,
                        _COMMUNITY_MEETUP_GALLERY_2,
                        _COMMUNITY_MEETUP_GALLERY_3,
                    ],
                    "items": [
                        {"stat": "15+", "title": "Meetups hosted"},
                        {"stat": "1,500+", "title": "Community members"},
                        {"stat": "12+", "title": "Cities"},
                    ],
                },
            ),
            (
                "venue",
                {
                    "_anchor_id": "venue",
                    "layout": "venue_map_split",
                    "title": "Venue",
                    "titleStyle": "uppercase",
                    "subtitle": "WeWork RMZ Millenia",
                    "address": "143, Dr. MGR Salai, Perungudi, Chennai - 600096",
                    "cta_label": "View on map",
                    "directions_url": "",
                    "map_embed_url": "",
                },
            ),
            (
                "faq",
                {
                    "layout": "two_column",
                    "title": "Before you RSVP",
                    "subtitle": "Tap a question — the answer stays on the right.",
                    "items": [
                        {
                            "question": "Is this free?",
                            "answer": "Yes. RSVP so we can plan food and seating. Walk-ins are welcome if we still have space.",
                        },
                        {
                            "question": "Who usually shows up?",
                            "answer": "Founders, product, and GTM folks from Chennai SaaS — plus a few operators visiting from other cities.",
                        },
                        {
                            "question": "Do I need to prepare a talk?",
                            "answer": "No. Open mic is optional. Most people come to listen, meet, and stay for the mixer.",
                        },
                    ],
                },
            ),
            (
                "book_demo",
                {
                    "_anchor_id": "registration",
                    "layout": "form_card",
                    "title": "RSVP now",
                    "subtitle": "Spots are limited. Reserve yours!",
                    "submitLabel": "RSVP now",
                    "footerNote": "We'll send you event details.",
                },
            ),
        ],
        "theme": {"accent_hex": "#FF5722", "page_bg": "#ffffff"},
    },
    "saas_conference": {
        "name": "SaaS conference",
        "description": (
            "Clean purple SaaS conference landing — full-bleed hero with stats, "
            "logos, why-attend cards, speakers, agenda, sponsor tiers, venue, "
            "two-column FAQ, register, and a highlight scoreboard."
        ),
        "is_default": False,
        "section_specs": [
            (
                "site_navigation",
                {
                    **_NAV_SAAS_CONFERENCE,
                    "layout": "transparent_over_hero",
                    "variant": "dark",
                    "overlap_next": True,
                    "text_color": "#FFFFFF",
                    "cta_color": "#5D3FD3",
                },
            ),
            (
                "hero",
                {
                    "layout": "full_bleed_image",
                    "variant": "image",
                    "showBadge": True,
                    "badgeText": "India's largest SaaS community event",
                    "headline": "SaaSBOOMi 2027",
                    "subheadline": "",
                    "body": (
                        "3 days of insights, challenges and inspiration for SaaS "
                        "founders, operators and investors."
                    ),
                    "sessionDate": "March 18 – 20, 2027",
                    "sessionLocation": "Chennai Trade Centre, Chennai, India",
                    "primaryCtaText": "Register now",
                    "primaryCtaAnchor": "registration",
                    "secondaryCtaText": "View agenda",
                    "secondaryCtaAnchor": "schedule",
                    "backgroundImageUrl": _SAAS_CONFERENCE_HERO_IMAGE,
                    "overlayColor": "#0A0618",
                    "contentAlign": "center",
                    "minHeight": "large",
                    "pullUnderNav": True,
                    "heroStats": [
                        {"stat": "3,000+", "title": "Attendees"},
                        {"stat": "500+", "title": "Companies"},
                        {"stat": "75+", "title": "Speakers"},
                        {"stat": "40+", "title": "Sessions"},
                        {"stat": "25+", "title": "Sponsors"},
                    ],
                },
            ),
            (
                "trusted_by",
                {
                    "layout": "logo_strip",
                    "title": "Trusted by industry leaders",
                    "titleStyle": "uppercase",
                    "logos": [
                        {"name": "AWS", "url": ""},
                        {"name": "HubSpot", "url": ""},
                        {"name": "Freshworks", "url": ""},
                        {"name": "Zoho", "url": ""},
                        {"name": "Salesforce", "url": ""},
                        {"name": "Superops", "url": ""},
                    ],
                },
            ),
            (
                "trusted_by",
                {
                    "_anchor_id": "sponsors",
                    "layout": "logo_grid",
                    "title": "Meet professionals from 500+ companies",
                    "titleStyle": "uppercase",
                    "footerCtaLabel": "View all companies",
                    "footerCtaAnchor": "sponsors",
                    "logos": [
                        {"name": "AWS", "url": ""},
                        {"name": "HubSpot", "url": ""},
                        {"name": "Freshworks", "url": ""},
                        {"name": "Zoho", "url": ""},
                        {"name": "Superops", "url": ""},
                        {"name": "Whatfix", "url": ""},
                        {"name": "Rocketlane", "url": ""},
                        {"name": "Factors.ai", "url": ""},
                    ],
                },
            ),
            (
                "why_meet_us",
                {
                    "_anchor_id": "why-attend",
                    "layout": "icon_grid",
                    "title": "Why attend SaaSBOOMi 2027?",
                    "iconStyle": "accent",
                    "panelTint": "#F3EFFF",
                    "items": [
                        {
                            "icon": "users",
                            "title": "Learn from industry leaders",
                            "body": "Insights from founders and GTM leaders shaping SaaS in India.",
                        },
                        {
                            "icon": "target",
                            "title": "Meet & network",
                            "body": "Connect with 3,000+ operators, investors, and partners.",
                        },
                        {
                            "icon": "zap",
                            "title": "Discover tools",
                            "body": "Explore platforms powering modern revenue teams.",
                        },
                        {
                            "icon": "chart",
                            "title": "Grow your pipeline",
                            "body": "Leave with playbooks you can apply to your next quarter.",
                        },
                        {
                            "icon": "award",
                            "title": "Celebrate excellence",
                            "body": "Startup awards, product showcases, and community moments.",
                        },
                    ],
                },
            ),
            (
                "speakers",
                {
                    "_anchor_id": "speakers",
                    "layout": "speaker_row",
                    "title": "Featured speakers",
                    "titleStyle": "uppercase",
                    "items": [
                        {
                            "name": "Priya Sharma",
                            "title": "CEO",
                            "company": "Northwind SaaS",
                            "photo_url": "",
                        },
                        {
                            "name": "Arjun Mehta",
                            "title": "VP Growth",
                            "company": "Contoso",
                            "photo_url": "",
                        },
                        {
                            "name": "Sarah Chen",
                            "title": "CMO",
                            "company": "Fabrikam",
                            "photo_url": "",
                        },
                        {
                            "name": "David Okonkwo",
                            "title": "Founder",
                            "company": "Tailspin",
                            "photo_url": "",
                        },
                        {
                            "name": "Meera Patel",
                            "title": "COO",
                            "company": "Stackline",
                            "photo_url": "",
                        },
                        {
                            "name": "James Liu",
                            "title": "Investor",
                            "company": "Summit Ventures",
                            "photo_url": "",
                        },
                    ],
                },
            ),
            (
                "schedule",
                {
                    "_anchor_id": "schedule",
                    "layout": "agenda_highlights_split",
                    "title": "Agenda overview",
                    "highlightsTitle": "Special highlights",
                    "titleStyle": "uppercase",
                    "sideImageUrl": _CONFERENCE_SUMMIT_HERO_IMAGE,
                    "days": [
                        {"key": "1", "label": "Day 1"},
                        {"key": "2", "label": "Day 2"},
                        {"key": "3", "label": "Day 3"},
                    ],
                    "items": [
                        {
                            "time": "09:00 AM",
                            "title": "Opening keynote",
                            "description": "State of SaaS in India.",
                            "day": "1",
                        },
                        {
                            "time": "11:00 AM",
                            "title": "GTM fireside chat",
                            "description": "How top teams scale pipeline.",
                            "day": "1",
                        },
                        {
                            "time": "02:00 PM",
                            "title": "Product showcase",
                            "description": "Live demos from leading platforms.",
                            "day": "1",
                        },
                        {
                            "time": "10:00 AM",
                            "title": "Workshop track",
                            "description": "Hands-on sessions for leaders.",
                            "day": "2",
                        },
                        {
                            "time": "04:00 PM",
                            "title": "Networking mixer",
                            "description": "Meet sponsors and fellow attendees.",
                            "day": "2",
                        },
                    ],
                    "highlights": [
                        {"icon": "award", "title": "Startup awards"},
                        {"icon": "layers", "title": "Product showcase"},
                        {"icon": "users", "title": "Founder lounge"},
                        {"icon": "target", "title": "Investor meetups"},
                        {"icon": "zap", "title": "Live demos"},
                        {"icon": "chart", "title": "Growth workshops"},
                    ],
                },
            ),
            (
                "resources",
                {
                    "layout": "featured_resource",
                    "awardsTitle": "Awards & recognition",
                    "title": "Past event highlights",
                    "titleStyle": "uppercase",
                    "videoLabel": "2026 highlights",
                    "sideImageUrl": _SAAS_CONFERENCE_HERO_IMAGE,
                    "galleryImages": _SAAS_CONFERENCE_GALLERY,
                    "awards": [
                        {"icon": "award", "title": "Featured by Forbes"},
                        {"icon": "users", "title": "4.9/5 satisfaction"},
                        {"icon": "chart", "title": "Inc42 & ET coverage"},
                        {"icon": "target", "title": "500+ companies yearly"},
                    ],
                    "items": [
                        {"stat": "2,800+", "title": "Attendees"},
                        {"stat": "450+", "title": "Companies"},
                        {"stat": "100+", "title": "Speakers"},
                        {"stat": "98%", "title": "Satisfaction"},
                    ],
                },
            ),
            (
                "trusted_by",
                {
                    "layout": "logo_grid",
                    "title": "Sponsors & partners",
                    "titleStyle": "uppercase",
                    "tiers": [
                        {
                            "label": "Platinum",
                            "logos": [
                                {"name": "AWS", "url": ""},
                                {"name": "Salesforce", "url": ""},
                            ],
                        },
                        {
                            "label": "Gold",
                            "logos": [
                                {"name": "Freshworks", "url": ""},
                                {"name": "HubSpot", "url": ""},
                                {"name": "Zoho", "url": ""},
                            ],
                        },
                        {
                            "label": "Community partners",
                            "logos": [
                                {"name": "Superops", "url": ""},
                                {"name": "Whatfix", "url": ""},
                                {"name": "Rocketlane", "url": ""},
                                {"name": "Factors.ai", "url": ""},
                            ],
                        },
                    ],
                },
            ),
            (
                "venue",
                {
                    "_anchor_id": "venue",
                    "layout": "details_with_photo",
                    "title": "Venue",
                    "titleStyle": "uppercase",
                    "subtitle": "Chennai Trade Centre",
                    "address": "Chennai Trade Centre, Nandambakkam, Chennai – 600089, India",
                    "cta_label": "View on map",
                    "directions_url": "",
                    "image_url": _SAAS_CONFERENCE_VENUE_IMAGE,
                    "amenities": [
                        {"icon": "car", "title": "Easy parking"},
                        {"icon": "building", "title": "Nearby hotels"},
                        {"icon": "wifi", "title": "High-speed Wi‑Fi"},
                    ],
                },
            ),
            (
                "faq",
                {
                    "_anchor_id": "faq",
                    "layout": "two_column",
                    "title": "Frequently asked questions",
                    "subtitle": "Select a question to read the answer beside it.",
                    "items": [
                        {
                            "question": "Where is the venue?",
                            "answer": "Chennai Trade Centre, Chennai, India. Full address and map are on the venue section.",
                        },
                        {
                            "question": "What's included in registration?",
                            "answer": "Access to all keynotes, sessions, networking events, and the sponsor expo hall.",
                        },
                        {
                            "question": "Can I transfer my ticket?",
                            "answer": "Yes — contact support up to 7 days before the event to transfer your pass.",
                        },
                        {
                            "question": "What’s the difference between passes?",
                            "answer": "Early bird and regular include the full program. VIP adds reserved seating, a speaker mixer, and the recap deck.",
                        },
                    ],
                },
            ),
            (
                "book_demo",
                {
                    "_anchor_id": "registration",
                    "layout": "form_card",
                    "title": "Complete your registration",
                    "subtitle": "Secure your spot at India's largest SaaS community conference.",
                },
            ),
            (
                "metrics_footer",
                {
                    "layout": "split_highlight",
                    "title": "SaaSBOOMi in numbers",
                    "subtitle": "What last year’s community looked like.",
                    "items": [
                        {"icon": "users", "value": "3,000+", "label": "Attendees"},
                        {"icon": "building", "value": "500+", "label": "Companies"},
                        {"icon": "zap", "value": "75+", "label": "Speakers"},
                        {"icon": "target", "value": "25+", "label": "Sponsors"},
                    ],
                },
            ),
        ],
        "theme": {"accent_hex": "#5D3FD3", "page_bg": "#F5F0FF"},
    },
}

def _ticketed_conference_specs() -> list[tuple[str, dict[str, Any] | None]]:
    """Conference / Summit, rewired to sell tickets and booths on the page."""
    specs: list[tuple[str, dict[str, Any] | None]] = []
    for section_type, overrides in BUILTIN_LANDING_TEMPLATES["conference_summit"]["section_specs"]:
        ov = copy.deepcopy(overrides) if overrides else {}
        if section_type == "book_demo":
            continue  # exhibitor-side block; booths are sold below instead
        if section_type == "site_navigation":
            ov["cta_label"] = "Get tickets"
            ov["cta_anchor_id"] = "tickets"
            ov["links"] = [
                {"label": "Agenda", "anchor_id": "schedule", "external_url": ""},
                {"label": "Speakers", "anchor_id": "speakers", "external_url": ""},
                {"label": "Tickets", "anchor_id": "tickets", "external_url": ""},
                {"label": "Exhibit", "anchor_id": "exhibitors", "external_url": ""},
                {"label": "FAQ", "anchor_id": "faq", "external_url": ""},
            ]
        elif section_type == "hero":
            ov["primaryCtaText"] = "Get tickets"
            ov["primaryCtaAnchor"] = "tickets"
        elif section_type == "cta_banner":
            for key in ("buttonAnchor", "ctaAnchor", "primaryCtaAnchor"):
                if key in ov:
                    ov[key] = "tickets"
            if "buttonText" in ov:
                ov["buttonText"] = "Get tickets"
        specs.append((section_type, ov or None))
        if section_type == "schedule":
            specs.append(
                (
                    "tickets",
                    {
                        "layout": "ticket_stubs",
                        "title": "Claim your seat",
                        "subtitle": "Early-bird pricing ends soon. Every pass includes your QR e-ticket for fast check-in.",
                    },
                )
            )
            specs.append(("exhibitors", {"layout": "tier_showcase"}))
    return specs


BUILTIN_LANDING_TEMPLATES["ticketed_conference"] = {
    "name": "Ticketed conference",
    "description": (
        "Conference landing that sells on the page — dark hero, agenda and speakers, "
        "ticket-stub pricing, exhibitor booth tiers, FAQ and a register band."
    ),
    "is_default": False,
    "section_specs": _ticketed_conference_specs(),
    "theme": copy.deepcopy(BUILTIN_LANDING_TEMPLATES["conference_summit"].get("theme") or {}),
}

def _footer_for(section_specs: list[tuple[str, dict[str, Any] | None]]) -> dict[str, Any]:
    """Footer whose links and button mirror the template's top navigation."""
    nav = next((ov or {} for t, ov in section_specs if t == "site_navigation"), {})
    anchors = {
        str((ov or {}).get("_anchor_id") or t.replace("_", "-")) for t, ov in section_specs
    }
    links = [
        dict(link)
        for link in nav.get("links") or []
        if isinstance(link, dict) and (link.get("external_url") or link.get("anchor_id") in anchors)
    ]
    footer: dict[str, Any] = {"layout": "columns"}
    if links:
        footer["links"] = links[:5]
    if nav.get("cta_label"):
        footer["ctaLabel"] = nav["cta_label"]
        footer["ctaAnchor"] = nav.get("cta_anchor_id") or ""
    return footer


# Every built-in template closes with a footer.
for _spec in BUILTIN_LANDING_TEMPLATES.values():
    _specs = _spec["section_specs"]
    if not any(t == "site_footer" for t, _ in _specs):
        _specs.append(("site_footer", _footer_for(_specs)))


WORKSPACE_BUILTIN_TEMPLATES: list[dict[str, Any]] = [
    {**spec, "key": key} for key, spec in BUILTIN_LANDING_TEMPLATES.items()
]


def builtin_landing_schema(template_key: str = DEFAULT_BUILTIN_TEMPLATE_KEY) -> dict[str, Any]:
    """Return a built-in template schema by key (defaults to meeting_accelerator)."""
    spec = (
        BUILTIN_LANDING_TEMPLATES.get(template_key)
        or BUILTIN_LANDING_TEMPLATES[DEFAULT_BUILTIN_TEMPLATE_KEY]
    )
    schema = build_landing_schema(spec["section_specs"])
    theme = spec.get("theme")
    if theme:
        schema["theme"].update(copy.deepcopy(theme))
    return schema


def list_builtin_templates() -> list[dict[str, Any]]:
    """Metadata for built-in template gallery (no full schema)."""
    return [
        {
            "key": key,
            "name": spec["name"],
            "description": spec["description"],
            "is_default": bool(spec.get("is_default")),
        }
        for key, spec in BUILTIN_LANDING_TEMPLATES.items()
    ]
