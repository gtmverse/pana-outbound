"""Canonical Composition JSON drafts per template — used in AI system prompt."""

from __future__ import annotations

import json

from .composition_builder import (
    build_agenda_composition,
    build_announcement_composition,
    build_countdown_composition,
    build_gradient_left_composition,
    build_last_call_composition,
    build_photo_hero_composition,
    build_social_proof_composition,
    build_speakers_lineup_composition,
    build_venue_composition,
    build_workshop_composition,
)
from .composition_validator import validate_composition
from .prompt_image import DEFAULT_CROWD_IMAGE_PROMPT

_ACCENT = "#7c3aed"
_EVENT = {
    "name": "SaaS Summit 2026",
    "dates": "March 15–17, 2026",
    "location": "Austin, TX",
    "city": "Austin",
    "venue": "Convention Center",
}


def _draft(*, template_id: str, variant: str, content: dict, composition: dict) -> dict:
    return {
        "template_id": template_id,
        "variant": variant,
        "content": content,
        "composition": composition,
    }


def build_all_golden_drafts() -> dict[str, dict]:
    """One validated draft per template_id for AI few-shot reference."""
    speakers = [
        {"name": "Alex Morgan", "title": "CEO", "imageUrl": ""},
        {"name": "Jordan Lee", "title": "CTO", "imageUrl": ""},
        {"name": "Sam Patel", "title": "VP Growth", "imageUrl": ""},
        {"name": "Casey Nguyen", "title": "CMO", "imageUrl": ""},
    ]
    agenda = [
        {"title": "Day 1", "subtitle": "Keynotes & panels"},
        {"title": "Day 2", "subtitle": "Workshops & demos"},
        {"title": "Day 3", "subtitle": "Networking & awards"},
    ]
    stats = [
        {"value": "500+", "label": "Attendees"},
        {"value": "40+", "label": "Speakers"},
    ]

    drafts = {
        "countdown": _draft(
            template_id="countdown",
            variant="dark",
            content={
                "headline": "",
                "subheadline": "Until SaaS Summit 2026",
                "cta_label": "Register Now",
                "countdown_days": "5",
                "countdown_label": "DAYS LEFT",
            },
            composition=build_countdown_composition(
                subheadline="Until SaaS Summit 2026",
                cta_label="Register Now",
                accent=_ACCENT,
                countdown_days="5",
                countdown_label="DAYS LEFT",
            ),
        ),
        "speakers_lineup": _draft(
            template_id="speakers_lineup",
            variant="light",
            content={
                "headline": "Meet Industry Leaders",
                "subheadline": "Learn from the best minds in SaaS.",
                "cta_label": "Register Now",
                "footer_note": "& many more!",
            },
            composition=build_speakers_lineup_composition(
                headline="Meet Industry Leaders",
                subheadline="Learn from the best minds in SaaS.",
                cta_label="Register Now",
                accent=_ACCENT,
                speakers=speakers,
                footer_note="& many more!",
            ),
        ),
        "event_announcement": _draft(
            template_id="event_announcement",
            variant="dark",
            content={
                "headline": "SaaS Summit 2026",
                "subheadline": "The premier B2B conference returns this March.",
                "cta_label": "Save Your Spot",
                "stat_line": "500+ attendees expected",
            },
            composition=build_announcement_composition(
                headline="SaaS Summit 2026",
                subheadline="The premier B2B conference returns this March.",
                cta_label="Save Your Spot",
                accent=_ACCENT,
                eyebrow="SAVE THE DATE",
                stat_line="500+ attendees expected",
            ),
        ),
        "agenda_overview": _draft(
            template_id="agenda_overview",
            variant="dark",
            content={
                "headline": "Agenda Overview",
                "subheadline": "",
                "cta_label": "View Full Agenda",
            },
            composition=build_agenda_composition(
                headline="Agenda Overview",
                cta_label="View Full Agenda",
                accent=_ACCENT,
                agenda_items=agenda,
            ),
        ),
        "venue_spotlight": _draft(
            template_id="venue_spotlight",
            variant="dark",
            content={
                "headline": "See You in Austin!",
                "subheadline": "Austin Convention Center",
                "cta_label": "View Location",
            },
            composition=build_venue_composition(
                headline="See You in Austin!",
                subheadline="Austin Convention Center",
                cta_label="View Location",
                accent=_ACCENT,
            ),
        ),
        "social_proof": _draft(
            template_id="social_proof",
            variant="light",
            content={
                "headline": "Join 500+ Industry Leaders",
                "subheadline": "Hear from 40+ speakers at SaaS Summit.",
                "cta_label": "Register Now",
            },
            composition=build_social_proof_composition(
                headline="Join 500+ Industry Leaders",
                subheadline="Hear from 40+ speakers at SaaS Summit.",
                cta_label="Register Now",
                accent=_ACCENT,
                stat_items=stats,
            ),
        ),
        "last_call": _draft(
            template_id="last_call",
            variant="light",
            content={
                "headline": "Last Call — Seats Almost Gone",
                "subheadline": "Don't miss the telecom event of the year.",
                "cta_label": "Grab Your Ticket",
            },
            composition=build_last_call_composition(
                headline="Last Call — Seats Almost Gone",
                subheadline="Don't miss the telecom event of the year.",
                cta_label="Grab Your Ticket",
                accent=_ACCENT,
                progress_percent=85,
            ),
        ),
        "workshop": _draft(
            template_id="workshop",
            variant="light",
            content={
                "headline": "Exclusive Workshops",
                "subheadline": "Limited spots available for just $149!",
                "cta_label": "Grab Your Ticket",
            },
            composition=build_workshop_composition(
                headline="Exclusive Workshops",
                subheadline="Limited spots available for just $149!",
                cta_label="Grab Your Ticket",
                accent=_ACCENT,
                ticket_price="$149",
                faq_items=[
                    {"q": "What's included?", "a": "Full workshop access and materials."},
                    {"q": "Refund policy?", "a": "Full refund up to 7 days before."},
                ],
                sponsors=["Gold Sponsor", "Silver Partner", "Bronze Co", "Media Partner"],
            ),
        ),
        "custom_gradient": _draft(
            template_id="custom",
            variant="light",
            content={
                "headline": "Connect With 2,000+ Leaders",
                "subheadline": "Network, learn, and grow at SaaS Summit.",
                "cta_label": "Register Now",
            },
            composition=build_gradient_left_composition(
                headline="Connect With 2,000+ Leaders",
                subheadline="Network, learn, and grow at SaaS Summit.",
                cta_label="Register Now",
                accent=_ACCENT,
            ),
        ),
        "custom_photo": _draft(
            template_id="custom",
            variant="light",
            content={
                "headline": "Join the Community",
                "subheadline": "Meet peers shaping the future of SaaS.",
                "cta_label": "Register Now",
            },
            composition=build_photo_hero_composition(
                headline="Join the Community",
                subheadline="Meet peers shaping the future of SaaS.",
                cta_label="Register Now",
                accent=_ACCENT,
                image_prompt=DEFAULT_CROWD_IMAGE_PROMPT,
            ),
        ),
    }
    return drafts


def validate_golden_drafts() -> list[str]:
    """Return validation errors across all golden drafts."""
    errors: list[str] = []
    for tid, draft in build_all_golden_drafts().items():
        comp = draft.get("composition")
        if not isinstance(comp, dict):
            errors.append(f"{tid}: missing composition")
            continue
        for err in validate_composition(comp):
            errors.append(f"{tid}: {err}")
    return errors


def format_golden_examples_for_prompt(*, compact: bool = True) -> str:
    """Format golden drafts for inclusion in the AI system prompt."""
    lines = [
        "Golden examples — match structure and component choices; adapt headline/text to event context:",
        "",
    ]
    for key, draft in build_all_golden_drafts().items():
        lines.append(f"--- {key} (template_id={draft['template_id']}, variant={draft['variant']}) ---")
        if compact:
            payload = json.dumps(draft, ensure_ascii=False, separators=(",", ":"))
        else:
            payload = json.dumps(draft, ensure_ascii=False, indent=2)
        lines.append(payload)
        lines.append("")
    return "\n".join(lines).strip()
