"""AI-assisted landing page generation and refinement."""
from __future__ import annotations

import copy
import json
import logging
import re
import uuid
from typing import Any, Optional

from common.openai_json import is_ai_available, openai_json_chat
from apps.landing_pages.models import LandingPage
from apps.landing_pages.services import default_landing_schema

logger = logging.getLogger(__name__)

ALLOWED_SECTION_TYPES = frozenset({
    "site_navigation",
    "site_footer",
    "hero",
    "cta_banner",
    "trusted_by",
    "why_meet_us",
    "team",
    "speakers",
    "schedule",
    "booth",
    "giveaways",
    "resources",
    "testimonials",
    "faq",
    "book_demo",
    "meeting_booking",
    "metrics_footer",
    "contact",
    "tickets",
    "exhibitors",
    # Legacy — still supported for existing pages and AI edits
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
    "venue",
})

FORM_LINK_SECTION_TYPES = frozenset({
    "registration",
    "attendees",
    "contact",
    "book_demo",
    "meeting_booking",
})

MAX_SECTIONS = 20

COLOR_NAME_TO_HEX = {
    "black": "#000000",
    "white": "#ffffff",
    "gray": "#6b7280",
    "grey": "#6b7280",
    "red": "#dc2626",
    "orange": "#f97316",
    "amber": "#f59e0b",
    "yellow": "#eab308",
    "green": "#16a34a",
    "emerald": "#10b981",
    "teal": "#14b8a6",
    "cyan": "#06b6d4",
    "blue": "#2563eb",
    "indigo": "#4f46e5",
    "violet": "#7c3aed",
    "purple": "#9333ea",
    "pink": "#ec4899",
    "rose": "#f43f5e",
}

SECTION_STARTER_PROPS: dict[str, dict[str, Any]] = {
    "site_navigation": {
        "layout": "logo_left_menu_right",
        "sticky": True,
        "variant": "dark",
        "overlap_next": False,
        "logo_text": "Your brand",
        "logo_url": "",
        "cta_label": "Register",
        "cta_anchor_id": "registration",
        "cta_external_url": "",
        "backgroundColor": "",
        "text_color": "",
        "cta_color": "",
        "links": [
            {"label": "About", "anchor_id": "about", "external_url": "", "style": "text"},
            {"label": "Venue", "anchor_id": "venue", "external_url": "", "style": "text"},
            {"label": "Register", "anchor_id": "registration", "external_url": "", "style": "button"},
        ],
    },
    "hero": {
        "layout": "centered_gradient",
        "variant": "gradient",
        "showBadge": True,
        "badgeText": "Featured event",
        "headline": "An experience worth showing up for",
        "subheadline": "Join leaders and peers for insights, connections, and practical takeaways.",
        "primaryCtaText": "Register now",
        "secondaryCtaText": "Learn more",
        "backgroundImageUrl": (
            "https://images.unsplash.com/photo-1540575467063-178a50c2df87"
            "?auto=format&fit=crop&w=1400&q=80"
        ),
        "gradientFrom": "#0f172a",
        "gradientVia": "#4c1d95",
        "gradientTo": "#312e81",
        "contentAlign": "center",
        "minHeight": "large",
    },
    "cta_banner": {
        "layout": "full_width_band",
        "headline": "Ready to join us?",
        "subheadline": "Reserve your spot before seats fill up.",
        "buttonText": "Register now",
        "buttonAnchor": "registration",
        "buttonUrl": "",
        "imageUrl": "",
        "background": "accent",
    },
    "trusted_by": {
        "layout": "logo_strip",
        "title": "Trusted by teams at",
        "quote": "",
        "logos": [
            {"name": "Northwind", "url": ""},
            {"name": "Contoso", "url": ""},
        ],
    },
    "why_meet_us": {
        "layout": "two_column",
        "title": "Why meet us at the event",
        "body": "We help event teams capture more qualified conversations and prove ROI.",
        "items": [
            {"title": "Focused ICP", "body": "Meet buyers already evaluating event tech."},
            {"title": "Live product", "body": "See workflows your team can ship next week."},
        ],
    },
    "team": {
        "layout": "card_grid",
        "title": "Meet the team",
        "members": [
            {"name": "Alex Morgan", "role": "Head of Events", "photo_url": "", "linkedin_url": ""},
        ],
    },
    "speakers": {
        "layout": "card_grid",
        "title": "Speakers",
        "subtitle": "Leaders sharing practical insights.",
        "items": [
            {"name": "Dr. Sam Rivera", "title": "Keynote", "company": "Northwind", "photo_url": ""},
        ],
    },
    "schedule": {
        "layout": "timeline",
        "title": "Event schedule",
        "items": [
            {"time": "9:00 AM", "title": "Doors open", "speaker": "", "location": "Main hall"},
        ],
    },
    "booth": {
        "layout": "map_plus_details",
        "title": "Visit our booth",
        "boothNumber": "B12",
        "hall": "Hall A",
        "directions": "",
        "map_embed_url": "",
        "floor_plan_url": "",
        "checklist": [],
    },
    "site_footer": {
        "layout": "columns",
        "logo_url": "",
        "logoText": "",
        "tagline": "Thanks for stopping by. We can't wait to see you there.",
        "links": [
            {"label": "About", "anchor_id": "about", "external_url": ""},
            {"label": "Agenda", "anchor_id": "schedule", "external_url": ""},
            {"label": "Venue", "anchor_id": "venue", "external_url": ""},
            {"label": "Register", "anchor_id": "registration", "external_url": ""},
        ],
        "socialLinks": [
            {"platform": "linkedin", "url": ""},
            {"platform": "x", "url": ""},
            {"platform": "instagram", "url": ""},
        ],
        "copyright": "",
        "showEventInfo": True,
        "showWordmark": True,
        "ctaTitle": "Your seat is waiting.",
        "ctaSubtitle": "Registration takes less than a minute.",
        "ctaLabel": "Register now",
        "ctaAnchor": "registration",
        "ctaExternalUrl": "",
        "backgroundColor": "",
    },
    "tickets": {
        "layout": "ticket_stubs",
        "eyebrow": "Tickets",
        "title": "Get your ticket",
        "subtitle": "Pick the pass that fits. Your e-ticket and QR code arrive by email the moment you check out.",
        "ctaLabel": "Get tickets",
        "highlight": "auto",
        "highlightLabel": "Most popular",
        "showRemaining": True,
        "showTrustRow": True,
        "footnote": "",
    },
    "exhibitors": {
        "layout": "tier_showcase",
        "eyebrow": "Exhibitors",
        "title": "Book your booth",
        "subtitle": "Meet buyers face to face. Every package includes the lead capture app and a listing on the event site.",
        "ctaLabel": "Book this booth",
        "highlight": "auto",
        "highlightLabel": "Best value",
        "stats": [
            {"value": "2,500+", "label": "attendees"},
            {"value": "60%", "label": "decision makers"},
            {"value": "2 days", "label": "on the floor"},
        ],
    },
    "giveaways": {
        "layout": "prize_cards",
        "title": "Giveaways",
        "subtitle": "Visit our booth and enter to win.",
        "items": [{"name": "Premium swag kit", "description": "Limited edition bundle."}],
        "ctaLabel": "Enter giveaway",
        "ctaAnchor": "registration",
    },
    "resources": {
        "layout": "download_cards",
        "title": "Resources",
        "subtitle": "Download guides and templates.",
        "items": [{"title": "Event playbook", "description": "PDF", "url": ""}],
    },
    "faq": {
        "layout": "accordion",
        "title": "Frequently asked questions",
        "items": [
            {
                "question": "Who should attend?",
                "answer": "Marketing, sales, and event leaders who want practical playbooks.",
            },
        ],
    },
    "book_demo": {
        "layout": "form_card",
        "title": "Book a demo",
        "subtitle": "See how we help teams run better events.",
        "bullets": ["Personalized walkthrough", "Q&A with our team"],
        "form_id": None,
        "background": "mist",
    },
    "meeting_booking": {
        "layout": "embed_calendly",
        "title": "Book a meeting",
        "subtitle": "Pick a time that works for you.",
        "embedUrl": "",
        "ctaLabel": "Open scheduler",
        "ctaUrl": "",
        "form_id": None,
    },
    "metrics_footer": {
        "layout": "dark_bar",
        "backgroundColor": "#000D21",
        "items": [
            {"icon": "building", "value": "100+", "label": "Companies"},
            {"icon": "trending", "value": "$2B+", "label": "Pipeline influenced"},
            {"icon": "users", "value": "90%", "label": "Customer retention"},
            {"icon": "zap", "value": "< 60 days", "label": "ROI"},
        ],
    },
    "details": {
        "title": "",
        "items": [
            {"label": "Date & time", "icon": "clock", "primary": "", "secondary": ""},
            {"label": "Venue", "icon": "building", "primary": "", "secondary": ""},
            {"label": "Location", "icon": "map-pin", "primary": "", "secondary": ""},
        ],
        "layout": "cards",
        "background": "mist",
    },
    "about": {
        "title": "Why you'll want to be there",
        "body": "Share what makes this event distinctive — speakers, format, outcomes, and community.",
        "background": "mist",
    },
    "venue": {
        "layout": "photo_plus_map",
        "title": "Venue & directions",
        "subtitle": "Everything you need to arrive relaxed and on time.",
        "image_url": "",
        "address": "",
        "cta_label": "Get directions",
        "directions_url": "",
        "map_embed_url": "",
        "showMap": True,
    },
    "registration": {
        "title": "Reserve your spot",
        "subtitle": "Secure your place in under a minute.",
        "form_id": None,
        "cardStyle": True,
        "background": "muted",
    },
    "contact": {
        "layout": "form_plus_info",
        "headline": "Questions before you register?",
        "subtitle": "Reach out — we typically reply within one business day.",
        "form_id": None,
        "email": "",
        "phone": "",
        "map_embed_url": "",
        "variant": "gradient",
        "accent_hex": "",
    },
    "attendees": {
        "title": "Who's joining",
        "emptyMessage": "Be the first to register.",
        "form_id": None,
        "showPhotos": True,
        "layout": "cards",
    },
    "share": {
        "title": "Share with your network",
        "subtitle": "Send the event link to teammates or post on social.",
        "showQr": True,
        "showCopyLink": True,
        "background": "muted",
    },
    "stats": {
        "showViews": True,
        "showRsvps": True,
        "viewsLabel": "Page views",
        "rsvpsLabel": "Registered",
    },
    "testimonials": {
        "layout": "cards",
        "heading": "Trusted by teams like yours",
        "subheading": "Social proof helps visitors feel confident before they register.",
        "items": [
            {
                "quote": "Well run, great content, and genuinely useful connections.",
                "author": "Alex Morgan",
                "role": "Marketing Director",
            },
        ],
    },
    "text": {
        "body": "Supporting copy for your event landing page.",
        "alignment": "left",
    },
    "media_text": {
        "heading": "See what awaits you",
        "body": "",
        "media_url": "",
        "layout": "image-right",
    },
    "media_text_list": {
        "heading": "Highlights",
        "items": [],
        "layout": "image-left",
    },
    "list": {
        "title": "Highlights",
        "items": [],
    },
    "embed": {
        "title": "",
        "embed_url": "",
        "aspect_ratio": "16:9",
    },
}


def _new_section_id() -> str:
    return str(uuid.uuid4())


def _normalize_hex_color(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    raw = value.strip()
    if not raw:
        return ""
    lowered = raw.lower()
    if lowered in COLOR_NAME_TO_HEX:
        return COLOR_NAME_TO_HEX[lowered]
    if re.fullmatch(r"#[0-9a-fA-F]{3}", raw):
        return "#" + "".join(ch * 2 for ch in raw[1:]).lower()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", raw):
        return raw.lower()
    return raw


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    normalized = _normalize_hex_color(hex_color)
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", normalized):
        return (79, 70, 229)
    return (
        int(normalized[1:3], 16),
        int(normalized[3:5], 16),
        int(normalized[5:7], 16),
    )


def _rgb_to_hex(r: int, g: int, b: int) -> str:
    return "#{:02x}{:02x}{:02x}".format(
        max(0, min(255, r)),
        max(0, min(255, g)),
        max(0, min(255, b)),
    )


def _shade_hex(hex_color: str, factor: float) -> str:
    """factor < 1 darkens, > 1 lightens."""
    r, g, b = _hex_to_rgb(hex_color)
    return _rgb_to_hex(int(r * factor), int(g * factor), int(b * factor))


def _hero_gradient_stops(hex_color: str) -> tuple[str, str, str]:
    base = _normalize_hex_color(hex_color) or "#4f46e5"
    return (
        _shade_hex(base, 1.08),
        base,
        _shade_hex(base, 0.55),
    )


def _merge_props(
    section_type: str,
    incoming: dict | None,
    base: dict | None = None,
) -> dict:
    starter = copy.deepcopy(SECTION_STARTER_PROPS.get(section_type, {}))
    merged = {**starter, **(base or {}), **(incoming or {})}
    if section_type in FORM_LINK_SECTION_TYPES and "form_id" not in (incoming or {}):
        if base and "form_id" in base:
            merged["form_id"] = base.get("form_id")
        else:
            merged["form_id"] = merged.get("form_id")
    return merged


def _normalize_section(raw: dict, base_section: dict | None = None) -> Optional[dict]:
    if not isinstance(raw, dict):
        return None
    stype = str(raw.get("type") or "").strip().lower()
    if stype not in ALLOWED_SECTION_TYPES:
        return None

    base = base_section if isinstance(base_section, dict) else {}
    section_id = str(raw.get("id") or base.get("id") or "").strip() or _new_section_id()
    anchor = str(raw.get("anchor_id") or base.get("anchor_id") or stype.replace("_", "-")).strip()
    anchor = re.sub(r"[^a-zA-Z0-9-_]", "-", anchor).strip("-").lower() or stype.replace("_", "-")

    incoming_props = raw.get("props") if isinstance(raw.get("props"), dict) else {}
    base_props = base.get("props") if isinstance(base.get("props"), dict) else {}

    return {
        "id": section_id,
        "type": stype,
        "anchor_id": anchor,
        "props": _merge_props(stype, incoming_props, base_props),
    }


def normalize_sections(
    raw_sections: list,
    *,
    existing_sections: list | None = None,
) -> list[dict]:
    if not isinstance(raw_sections, list):
        raw_sections = []
    existing_by_id = {}
    existing_by_type: dict[str, list[dict]] = {}
    for sec in existing_sections or []:
        if not isinstance(sec, dict):
            continue
        sid = str(sec.get("id") or "")
        if sid:
            existing_by_id[sid] = sec
        st = str(sec.get("type") or "")
        existing_by_type.setdefault(st, []).append(sec)

    out: list[dict] = []
    used_existing_ids: set[str] = set()

    for raw in raw_sections[:MAX_SECTIONS]:
        if not isinstance(raw, dict):
            continue
        sid = str(raw.get("id") or "").strip()
        base = existing_by_id.get(sid) if sid else None
        if base is None:
            st = str(raw.get("type") or "").strip().lower()
            candidates = existing_by_type.get(st, [])
            for cand in candidates:
                cid = str(cand.get("id") or "")
                if cid and cid not in used_existing_ids:
                    base = cand
                    break
        normalized = _normalize_section(raw, base)
        if normalized:
            used_existing_ids.add(str(normalized["id"]))
            out.append(normalized)

    return out


def _default_nested_dict(key: str, incoming: dict, base: dict | None) -> dict:
    inc = incoming.get(key) if isinstance(incoming.get(key), dict) else {}
    b = base.get(key) if isinstance((base or {}).get(key), dict) else {}
    return {**b, **inc}


def _normalize_theme(incoming: dict, base: dict | None) -> dict:
    inc = incoming if isinstance(incoming, dict) else {}
    b = base if isinstance(base, dict) else {}
    accent = inc.get("accent_hex") if "accent_hex" in inc else b.get("accent_hex")
    page_bg = inc.get("page_bg") if "page_bg" in inc else b.get("page_bg")
    heading_font = inc.get("heading_font") if "heading_font" in inc else b.get("heading_font", "")
    body_font = inc.get("body_font") if "body_font" in inc else b.get("body_font", "")
    return {
        "accent_hex": _normalize_hex_color(accent) or "#4f46e5",
        "page_bg": _normalize_hex_color(page_bg) or "#f4f4f5",
        "heading_font": str(heading_font or ""),
        "body_font": str(body_font or ""),
    }


def _normalize_seo(incoming: dict, base: dict | None) -> dict:
    inc = incoming if isinstance(incoming, dict) else {}
    b = base if isinstance(base, dict) else {}
    return {
        "meta_title": str(inc.get("meta_title") if "meta_title" in inc else b.get("meta_title", "")),
        "meta_description": str(
            inc.get("meta_description") if "meta_description" in inc else b.get("meta_description", "")
        ),
        "og_image_url": str(inc.get("og_image_url") if "og_image_url" in inc else b.get("og_image_url", "")),
        "noindex": bool(inc.get("noindex") if "noindex" in inc else b.get("noindex", False)),
    }


def normalize_schema(
    raw: dict,
    *,
    prompt: str = "",
    base_schema: dict | None = None,
    existing_sections: list | None = None,
) -> dict:
    base = copy.deepcopy(base_schema) if isinstance(base_schema, dict) else {}
    incoming = raw if isinstance(raw, dict) else {}

    name = str(incoming.get("name") or base.get("name") or "").strip()
    description = str(incoming.get("description") or base.get("description") or prompt).strip()

    schema_in = incoming.get("schema") if isinstance(incoming.get("schema"), dict) else incoming
    raw_sections = schema_in.get("sections") if isinstance(schema_in, dict) and "sections" in schema_in else incoming.get("sections")
    if not isinstance(raw_sections, list) or not raw_sections:
        raw_sections = base.get("sections") if isinstance(base.get("sections"), list) else []
    if not raw_sections and existing_sections:
        raw_sections = existing_sections

    sections = normalize_sections(
        raw_sections,
        existing_sections=existing_sections or base.get("sections"),
    )
    if not sections:
        fallback = default_landing_schema()
        sections = normalize_sections(fallback.get("sections", []))

    theme_raw = schema_in.get("theme") if isinstance(schema_in.get("theme"), dict) else incoming.get("theme")
    branding = _default_nested_dict("branding", schema_in, base)
    share_utm = _default_nested_dict("share_utm", schema_in, base)
    theme = _normalize_theme(theme_raw or {}, base.get("theme"))
    seo = _normalize_seo(
        schema_in.get("seo") if isinstance(schema_in.get("seo"), dict) else incoming.get("seo") or {},
        base.get("seo"),
    )

    result = {
        "version": 1,
        "branding": branding,
        "theme": theme,
        "share_utm": share_utm,
        "seo": seo,
        "sections": sections,
    }
    return {
        "name": name[:200] if name else (prompt.strip()[:80] or "New landing page"),
        "description": description[:2000],
        "schema": _apply_instruction_design_hints(prompt, result),
    }


def _extract_color_from_instruction(instruction: str) -> Optional[str]:
    text = instruction.lower()
    for name, hex_value in COLOR_NAME_TO_HEX.items():
        if re.search(rf"\b{re.escape(name)}\b", text):
            return hex_value
    hex_match = re.search(r"(#[0-9a-fA-F]{3,6})\b", instruction)
    if hex_match:
        return _normalize_hex_color(hex_match.group(1))
    return None


def _apply_instruction_design_hints(instruction: str, schema: dict) -> dict:
    color = _extract_color_from_instruction(instruction)
    if not color:
        return schema

    out = copy.deepcopy(schema)
    text = instruction.lower()
    theme = out.setdefault("theme", {})
    sections = out.get("sections")

    hero_related = bool(re.search(r"\bhero\b", text))
    wants_hero_gradient = hero_related and (
        "gradient" in text or ("background" in text and "gradient" in text)
        or re.search(r"\bhero\s+(background|bg)\b", text)
    )
    wants_hero_solid = hero_related and "background" in text and "gradient" not in text

    if isinstance(sections, list) and wants_hero_gradient:
        grad_from, grad_via, grad_to = _hero_gradient_stops(color)
        for sec in sections:
            if not isinstance(sec, dict) or sec.get("type") != "hero":
                continue
            props = sec.setdefault("props", {})
            props["variant"] = "gradient"
            props["gradientFrom"] = grad_from
            props["gradientVia"] = grad_via
            props["gradientTo"] = grad_to
    elif isinstance(sections, list) and wants_hero_solid:
        for sec in sections:
            if not isinstance(sec, dict) or sec.get("type") != "hero":
                continue
            props = sec.setdefault("props", {})
            props["variant"] = "solid"
            props["solidColor"] = color

    if hero_related and (wants_hero_gradient or wants_hero_solid):
        out["theme"] = theme
        return out

    if re.search(r"\b(page|canvas)\s+background\b", text):
        theme["page_bg"] = color
    elif re.search(r"\b(accent|theme|primary|brand)\b", text):
        theme["accent_hex"] = color
    elif "background" in text and not hero_related:
        theme["page_bg"] = color
    elif re.search(r"\b(color|colour)\b", text):
        theme["accent_hex"] = color

    out["theme"] = theme
    return out


def _system_prompt() -> str:
    allowed = ", ".join(sorted(ALLOWED_SECTION_TYPES))
    return f"""You generate JSON for an event landing page builder.
Return ONLY valid JSON with keys: name, description, schema.
schema must include: version (1), branding, theme, seo, share_utm, sections.

Allowed section types: {allowed}.
User synonyms: contact form/register/signup → registration or book_demo; location/map/booth → booth or venue; date/time/agenda → schedule or details; menu/nav → site_navigation; partners/logos → trusted_by; speakers → speakers; FAQ/questions → faq; demo → book_demo; meeting/calendar → meeting_booking; downloads → resources; prizes/swag → giveaways.

Each section: type, label optional, id optional, anchor_id optional, props (copy, colors, layout).
Professional blocks use props.layout for structural preset (e.g. hero: centered_gradient, split_image_right, full_bleed_image, minimal_headline).
hero props: layout, variant (gradient|image|solid), gradientFrom, gradientVia, gradientTo (hex), solidColor, backgroundImageUrl, headline, subheadline.
theme: accent_hex, page_bg (hex colors), heading_font, body_font.
seo: meta_title, meta_description, og_image_url, noindex.
registration/attendees/contact/book_demo/meeting_booking: keep form_id null unless user names a specific form.

For create prompts listing blocks + theme, include only requested sections plus site_navigation when multiple anchors exist.
Order: site_navigation → hero → trusted_by/why_meet_us → speakers/schedule → book_demo/registration → faq → contact.
Preserve section ids when editing an existing page unless removing sections.
Design-only edits: update theme or section props; keep section ids and order when possible.

Design quality rules:
- Prefer professional blocks (site_navigation, hero, speakers, schedule, trusted_by, faq, book_demo, cta_banner) over legacy blocks unless the user asks for registration forms, venue maps, or embeds.
- Always include site_navigation when the page has 3+ sections with anchor links.
- Set theme.accent_hex and page_bg to complementary hex colors (not plain gray unless requested).
- Use hero layout split_image_right for product launches, full_bleed_image for summits, minimal_headline for casual meetups.
- Populate headline, subheadline, and section titles with polished marketing copy — never leave sections empty.
- Use props.layout matching the event type (timeline schedule for conferences, accordion faq, card_grid speakers).
- Limit to 6–10 sections for a focused, premium page."""


def _call_openai_create(prompt: str) -> dict:
    return openai_json_chat(
        system=_system_prompt(),
        user=f"Create an event landing page for: {prompt}",
    )


def _call_openai_refine(current: dict, instruction: str) -> dict:
    return openai_json_chat(
        system=_system_prompt(),
        user=(
            "Update this existing landing page based on the instruction. "
            "Return the full updated JSON with name, description, schema.\n\n"
            f"Current landing page:\n{json.dumps(current)}\n\n"
            f"Instruction: {instruction}"
        ),
    )


def generate_draft_from_prompt(prompt: str) -> dict:
    instruction = prompt.strip()
    last_error: Optional[Exception] = None
    for attempt in range(2):
        try:
            raw = _call_openai_create(instruction)
            return normalize_schema(raw, prompt=instruction)
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            last_error = exc
            logger.warning("Landing AI parse attempt %s failed: %s", attempt + 1, exc)
        except Exception:
            raise

    logger.error("Landing AI generation failed after retries: %s", last_error)
    fallback = default_landing_schema()
    return normalize_schema(
        {"name": instruction[:80], "description": instruction, "schema": fallback},
        prompt=instruction,
    )


def generate_landing_from_prompt(
    *,
    workspace,
    prompt: str,
    is_default: bool = False,
    created_by=None,
) -> LandingPage:
    draft = generate_draft_from_prompt(prompt.strip())
    lp = LandingPage.objects.create(
        workspace=workspace,
        name=draft["name"],
        description=draft.get("description", ""),
        schema=draft.get("schema", default_landing_schema()),
        is_default=bool(is_default),
        created_by=created_by,
    )
    if is_default:
        LandingPage.objects.filter(workspace=workspace, is_default=True).exclude(pk=lp.pk).update(
            is_default=False
        )
    return lp


def refine_landing_page_from_prompt(*, landing_page: LandingPage, prompt: str) -> LandingPage:
    instruction = prompt.strip()
    current = {
        "name": landing_page.name,
        "description": landing_page.description,
        "schema": landing_page.schema or default_landing_schema(),
    }
    last_error: Optional[Exception] = None
    draft: Optional[dict] = None

    for attempt in range(2):
        try:
            raw = _call_openai_refine(current, instruction)
            draft = normalize_schema(
                raw,
                prompt=instruction,
                base_schema=current["schema"],
                existing_sections=current["schema"].get("sections"),
            )
            break
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            last_error = exc
            logger.warning("Landing AI refine attempt %s failed: %s", attempt + 1, exc)

    if draft is None:
        logger.error("Landing AI refine failed after retries: %s", last_error)
        raise ValueError("Could not apply AI changes to this landing page.")

    landing_page.name = draft["name"]
    landing_page.description = draft.get("description", "")
    landing_page.schema = draft.get("schema", {})
    landing_page.save(update_fields=["name", "description", "schema", "updated_at"])
    return landing_page


def refine_event_landing_from_prompt(*, event, prompt: str):
    """Apply AI edit to event.landing_document."""
    from apps.landing_pages.services import default_landing_schema

    instruction = prompt.strip()
    doc = event.landing_document if isinstance(event.landing_document, dict) else {}
    if not doc.get("sections"):
        doc = default_landing_schema()

    current = {
        "name": event.name,
        "description": event.description or "",
        "schema": doc,
    }
    last_error: Optional[Exception] = None
    draft: Optional[dict] = None

    for attempt in range(2):
        try:
            raw = _call_openai_refine(current, instruction)
            draft = normalize_schema(
                raw,
                prompt=instruction,
                base_schema=doc,
                existing_sections=doc.get("sections"),
            )
            break
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            last_error = exc
            logger.warning("Event landing AI refine attempt %s failed: %s", attempt + 1, exc)

    if draft is None:
        logger.error("Event landing AI refine failed: %s", last_error)
        raise ValueError("Could not apply AI changes to this landing page.")

    event.landing_document = draft.get("schema", doc)
    event.save(update_fields=["landing_document", "updated_at"])
    return event


__all__ = ["is_ai_available", "generate_landing_from_prompt", "refine_landing_page_from_prompt", "refine_event_landing_from_prompt", "normalize_schema"]
