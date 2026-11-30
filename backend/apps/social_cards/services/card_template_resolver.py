"""Detect card template intent from user prompts (countdown, speakers, etc.)."""

from __future__ import annotations

import re

COUNTDOWN_KEYWORDS = (
    "countdown",
    "days left",
    "day left",
    "hours left",
    "until the event",
    "until event",
)

SPEAKERS_KEYWORDS = (
    "speaker lineup",
    "speakers lineup",
    "meet our speakers",
    "meet the speakers",
    "speaker grid",
    "speaker roster",
    "industry leaders",
    "featured speakers",
)

ANNOUNCEMENT_KEYWORDS = (
    "save the date",
    "event announcement",
    "announce our event",
    "announcing",
    "launch event",
    "we're live",
)

AGENDA_KEYWORDS = (
    "agenda overview",
    "event agenda",
    "schedule overview",
    "view agenda",
    "full agenda",
    "conference agenda",
)

VENUE_KEYWORDS = (
    "venue spotlight",
    "venue highlight",
    "see you in",
    "location card",
    "where to find us",
    "event location",
    "venue card",
)

SOCIAL_PROOF_KEYWORDS = (
    "social proof",
    "stat pill",
    "stat pills",
    "statpill",
)

LAST_CALL_KEYWORDS = (
    "last call",
    "final days",
    "ending soon",
    "selling out",
    "almost sold out",
    "hurry",
    "last chance",
)

WORKSHOP_KEYWORDS = (
    "workshop card",
    "ticket tier",
    "faq section",
    "sponsor logo grid",
    "sponsor logo",
)

# Components that mean the AI (or a card template) already chose a non-networking layout.
SPECIALIZED_COMPONENT_IDS = frozenset(
    {
        "BgMeshGradient",
        "BgAuroraGradient",
        "BgBokehOrbs",
        "StatPill",
        "StatPillRow",
        "CtaUrgentOrange",
        "ConfettiOverlay",
        "ProgressBar",
        "TicketTierCard",
        "WorkshopCard",
        "FaqList",
        "FaqAccordionRow",
        "SponsorLogoGrid",
        "SponsorLogoCell",
        "CountdownRing",
        "AgendaTimeline",
        "SpeakerGrid2x2",
        "VenuePinGraphic",
        "PrizeHighlightBlock",
        "UrgencyBadge",
    }
)

SPECIALIZED_PROMPT_KEYWORDS = (
    *SOCIAL_PROOF_KEYWORDS,
    *LAST_CALL_KEYWORDS,
    *WORKSHOP_KEYWORDS,
    "mesh gradient",
    "confetti",
    "progress bar",
    "ctaurgentorange",
    "urgent orange",
    "faq",
    "sponsor",
    "ticket tier",
)

DARK_CARD_TEMPLATES = frozenset(
    {
        "countdown",
        "event_announcement",
        "agenda_overview",
        "venue_spotlight",
    }
)


def template_id_from_prompt(prompt: str) -> str | None:
    p = (prompt or "").lower()
    if not p:
        return None

    if any(k in p for k in SOCIAL_PROOF_KEYWORDS):
        return "social_proof"
    if "stat pill" in p or ("attendees" in p and "speaker" in p and "mesh" in p):
        return "social_proof"

    if any(k in p for k in LAST_CALL_KEYWORDS):
        return "last_call"
    if any(k in p for k in ("confetti", "progress bar", "ctaurgentorange", "urgent orange")):
        return "last_call"

    if any(k in p for k in WORKSHOP_KEYWORDS):
        return "workshop"
    if "workshop" in p and any(k in p for k in ("ticket", "faq", "sponsor", "$")):
        return "workshop"

    if any(k in p for k in COUNTDOWN_KEYWORDS):
        return "countdown"
    if re.search(r"\b\d+\s*days?\s+left\b", p):
        return "countdown"

    if any(k in p for k in SPEAKERS_KEYWORDS):
        return "speakers_lineup"
    if "speaker" in p and any(k in p for k in ("lineup", "grid", "roster", "meet", "leaders")):
        return "speakers_lineup"

    if any(k in p for k in ANNOUNCEMENT_KEYWORDS):
        return "event_announcement"
    if any(k in p for k in ("save the date", "announcement")) and "speaker" not in p:
        return "event_announcement"

    if any(k in p for k in AGENDA_KEYWORDS):
        return "agenda_overview"
    if "agenda" in p and "workshop" not in p:
        if "schedule" in p and "session" not in p:
            return "agenda_overview"
        if "agenda overview" in p or "event agenda" in p or "full agenda" in p:
            return "agenda_overview"

    if any(k in p for k in VENUE_KEYWORDS):
        return "venue_spotlight"
    if "venue" in p and any(k in p for k in ("spotlight", "location", "city", "where")):
        return "venue_spotlight"

    return None


def parse_countdown_days(content: dict, prompt: str) -> str:
    days = str(content.get("countdown_days") or "").strip()
    if days:
        return days
    m = re.search(r"(\d+)\s*days?\s+left", (prompt or "").lower())
    if m:
        return m.group(1)
    m = re.search(r"\b(\d+)\s*days?\b", (prompt or "").lower())
    if m:
        return m.group(1)
    return "3"


def parse_countdown_label(content: dict) -> str:
    label = str(content.get("countdown_label") or "").strip()
    if label:
        return label.upper()
    return "DAYS LEFT"


def resolve_speaker_items(content: dict, event_context: dict | None = None) -> list[dict]:
    """Up to 4 speakers for lineup grid."""
    items: list[dict] = []
    for raw in (content.get("items") or [])[:4]:
        if not isinstance(raw, dict):
            continue
        name = str(raw.get("title") or raw.get("name") or "").strip()
        title = str(raw.get("subtitle") or raw.get("title") or raw.get("role") or "").strip()
        image = str(raw.get("image") or raw.get("photo_url") or raw.get("imageUrl") or "").strip()
        if name:
            items.append({"name": name, "title": title, "imageUrl": image})

    ctx = event_context if isinstance(event_context, dict) else {}
    for sp in (ctx.get("speakers") or []):
        if len(items) >= 4:
            break
        if not isinstance(sp, dict):
            continue
        name = str(sp.get("name") or "").strip()
        if not name or any(i["name"] == name for i in items):
            continue
        items.append(
            {
                "name": name,
                "title": str(sp.get("title") or sp.get("role") or "").strip(),
                "imageUrl": str(sp.get("photo_url") or sp.get("image") or "").strip(),
            }
        )

    placeholders = [
        {"name": "Alex Morgan", "title": "Keynote", "imageUrl": ""},
        {"name": "Jordan Lee", "title": "Product", "imageUrl": ""},
        {"name": "Sam Patel", "title": "Growth", "imageUrl": ""},
        {"name": "Casey Nguyen", "title": "Engineering", "imageUrl": ""},
    ]
    while len(items) < 4:
        items.append(dict(placeholders[len(items)]))
    return items[:4]


def resolve_agenda_items(content: dict, event_context: dict | None = None) -> list[dict]:
    """Up to 4 agenda day/session rows."""
    items: list[dict] = []
    for raw in (content.get("items") or [])[:4]:
        if not isinstance(raw, dict):
            continue
        title = str(raw.get("title") or raw.get("name") or "").strip()
        subtitle = str(raw.get("subtitle") or raw.get("description") or "").strip()
        if title:
            items.append({"title": title, "subtitle": subtitle})

    ctx = event_context if isinstance(event_context, dict) else {}
    for row in (ctx.get("schedule") or [])[:4]:
        if len(items) >= 4:
            break
        if not isinstance(row, dict):
            continue
        title = str(row.get("title") or row.get("day") or row.get("name") or "").strip()
        subtitle = str(row.get("subtitle") or row.get("description") or "").strip()
        if title and not any(i["title"] == title for i in items):
            items.append({"title": title, "subtitle": subtitle})

    defaults = [
        {"title": "Day 1", "subtitle": "Keynotes & panels"},
        {"title": "Day 2", "subtitle": "Workshops & demos"},
        {"title": "Day 3", "subtitle": "Networking & awards"},
    ]
    while len(items) < 3:
        items.append(dict(defaults[len(items)]))
    return items[:4]


def default_eyebrow_for_template(template_id: str) -> str:
    if template_id == "event_announcement":
        return "SAVE THE DATE"
    if template_id == "last_call":
        return "LAST CALL"
    return ""


def _tree_walk(node: dict):
    if not isinstance(node, dict):
        return
    yield node
    for child in node.get("children") or []:
        if isinstance(child, dict):
            yield from _tree_walk(child)


def composition_has_specialized_components(composition: dict) -> bool:
    tree = composition.get("tree") if isinstance(composition, dict) else None
    if not isinstance(tree, dict):
        return False
    for node in _tree_walk(tree):
        comp = node.get("component")
        if comp in SPECIALIZED_COMPONENT_IDS:
            return True
    return False


def prompt_requests_specialized_layout(prompt: str) -> bool:
    if template_id_from_prompt(prompt):
        return True
    p = (prompt or "").lower()
    return any(k in p for k in SPECIALIZED_PROMPT_KEYWORDS)


def should_apply_networking_shell(prompt: str, composition: dict) -> bool:
    """Only replace AI tree with networking gradient/solid for plain networking prompts."""
    if prompt_requests_specialized_layout(prompt):
        return False
    if composition_has_specialized_components(composition):
        return False
    p = (prompt or "").lower()
    networking_hints = (
        "networking",
        "community",
        "connect with",
        "meet people",
        "crowd photo",
        "photo background",
    )
    if any(k in p for k in networking_hints):
        return True
    return prompt_wants_basic_background_only(prompt)


def prompt_wants_basic_background_only(prompt: str) -> bool:
    from .prompt_image import prompt_wants_gradient_background, prompt_wants_solid_background

    if not (prompt_wants_gradient_background(prompt) or prompt_wants_solid_background(prompt)):
        return False
    return not prompt_requests_specialized_layout(prompt)


def parse_progress_percent(content: dict, prompt: str) -> int:
    for raw in (str(content.get("progress") or ""), prompt or ""):
        m = re.search(r"(\d+)\s*%", raw)
        if m:
            return min(100, max(0, int(m.group(1))))
        m = re.search(r"(\d+)\s*%\s*sold", raw.lower())
        if m:
            return min(100, max(0, int(m.group(1))))
    return 85


def parse_ticket_price(content: dict, prompt: str) -> str:
    price = str(content.get("price") or content.get("ticket_price") or "").strip()
    if price:
        return price if price.startswith("$") else f"${price}"
    m = re.search(r"\$\s*(\d+(?:\.\d{2})?)", prompt or "")
    if m:
        return f"${m.group(1)}"
    return "$149"


def resolve_stat_pill_items(content: dict, prompt: str) -> list[dict]:
    items: list[dict] = []
    for raw in (content.get("items") or []):
        if not isinstance(raw, dict):
            continue
        value = str(raw.get("value") or raw.get("title") or "").strip()
        label = str(raw.get("label") or raw.get("subtitle") or "").strip()
        if value:
            items.append({"value": value, "label": label})

    for m in re.finditer(r"(\d+\+?)\s+([a-zA-Z]+)", prompt or ""):
        value, label = m.group(1), m.group(2).strip()
        if label.lower() in ("attendees", "speakers", "sessions", "days", "sponsors"):
            entry = {"value": value, "label": label.capitalize()}
            if not any(i["value"] == entry["value"] for i in items):
                items.append(entry)

    if not items:
        items = [
            {"value": "500+", "label": "Attendees"},
            {"value": "40+", "label": "Speakers"},
        ]
    return items[:4]


def resolve_faq_items(content: dict) -> list[dict]:
    items: list[dict] = []
    for raw in (content.get("items") or content.get("faqs") or []):
        if isinstance(raw, dict):
            q = str(raw.get("question") or raw.get("q") or raw.get("title") or "").strip()
            a = str(raw.get("answer") or raw.get("a") or raw.get("subtitle") or "").strip()
            if q:
                items.append({"q": q, "a": a})
    if not items:
        items = [
            {"q": "What's included?", "a": "Full conference access and workshops."},
            {"q": "Refund policy?", "a": "Full refund up to 7 days before the event."},
        ]
    return items[:4]


def resolve_sponsor_names(content: dict) -> list[str]:
    names: list[str] = []
    for raw in (content.get("sponsors") or content.get("logos") or content.get("items") or []):
        if isinstance(raw, str) and raw.strip():
            names.append(raw.strip())
        elif isinstance(raw, dict):
            name = str(raw.get("name") or raw.get("title") or "").strip()
            if name:
                names.append(name)
    return names[:4] if names else ["Gold Sponsor", "Silver Partner", "Bronze Co", "Media Partner"]
