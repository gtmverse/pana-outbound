"""Build event context JSON for social card AI generation."""
from __future__ import annotations

from typing import Any


def _format_event_dates(event) -> str:
    parts = []
    if event.start_date:
        parts.append(event.start_date.isoformat())
    if event.end_date and event.end_date != event.start_date:
        parts.append(event.end_date.isoformat())
    return " – ".join(parts) if parts else ""


def _extract_landing_sections(landing_document: dict) -> dict[str, Any]:
    if not isinstance(landing_document, dict):
        return {}
    sections = landing_document.get("sections") or []
    out: dict[str, Any] = {
        "speakers": [],
        "schedule": [],
        "sponsors": [],
        "faq": [],
        "testimonials": [],
        "stats": [],
    }
    for sec in sections:
        if not isinstance(sec, dict):
            continue
        stype = sec.get("type") or ""
        props = sec.get("props") or {}
        if stype == "speakers":
            items = props.get("speakers") or props.get("items") or []
            if isinstance(items, list):
                out["speakers"].extend(items[:8])
        elif stype == "schedule":
            items = props.get("days") or props.get("items") or props.get("sessions") or []
            if isinstance(items, list):
                out["schedule"].extend(items[:12])
        elif stype in ("trusted_by", "sponsors"):
            items = props.get("logos") or props.get("sponsors") or props.get("items") or []
            if isinstance(items, list):
                out["sponsors"].extend(items[:10])
        elif stype == "faq":
            items = props.get("items") or props.get("questions") or []
            if isinstance(items, list):
                out["faq"].extend(items[:6])
        elif stype == "testimonials":
            items = props.get("items") or props.get("testimonials") or []
            if isinstance(items, list):
                out["testimonials"].extend(items[:4])
        elif stype == "stats":
            items = props.get("items") or props.get("stats") or []
            if isinstance(items, list):
                out["stats"].extend(items[:6])
    return out


def build_event_context(event) -> dict[str, Any]:
    location_parts = [p for p in [event.venue_name, event.city, event.state, event.country] if p]
    landing_doc = getattr(event, "landing_document", None) or {}
    landing = _extract_landing_sections(landing_doc)
    theme = landing_doc.get("theme") if isinstance(landing_doc, dict) else {}
    seo = landing_doc.get("seo") if isinstance(landing_doc, dict) else {}
    hero_image = ""
    if isinstance(landing_doc, dict):
        for sec in landing_doc.get("sections") or []:
            if isinstance(sec, dict) and sec.get("type") == "hero":
                props = sec.get("props") or {}
                hero_image = props.get("backgroundImageUrl") or props.get("background_image") or ""
                break
    theme_accent = ""
    if isinstance(theme, dict):
        raw = theme.get("accent_hex") or ""
        if isinstance(raw, str) and raw.startswith("#"):
            theme_accent = raw
    return {
        "name": event.name,
        "description": (event.description or "")[:2000],
        "dates": _format_event_dates(event),
        "start_date": event.start_date.isoformat() if event.start_date else None,
        "end_date": event.end_date.isoformat() if event.end_date else None,
        "venue": event.venue_name or "",
        "city": event.city or "",
        "location": ", ".join(location_parts),
        "cover_image": event.cover_image or "",
        "hero_image": hero_image,
        "og_image": (seo.get("og_image_url") if isinstance(seo, dict) else "") or "",
        "theme_accent": theme_accent,
        "speakers": landing.get("speakers") or [],
        "schedule": landing.get("schedule") or [],
        "sponsors": landing.get("sponsors") or [],
        "faq": landing.get("faq") or [],
        "testimonials": landing.get("testimonials") or [],
        "stats": landing.get("stats") or [],
    }
