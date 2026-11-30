"""Map curated EventDirectoryEntry rows to workspace Event create/prefill payloads."""

from __future__ import annotations

import re
from typing import Any

from apps.platform.models.event_directory import EventDirectoryEntry

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_ATTENDANCE_RE = re.compile(
    r"(\d[\d,.\s]*)\s*([kKmM])?",
    re.IGNORECASE,
)
_CURRENCY_RE = re.compile(
    r"[\$€£]?\s*([\d,]+(?:\.\d+)?)\s*([kKmM])?",
    re.IGNORECASE,
)


def strip_html(value: str) -> str:
    text = _HTML_TAG_RE.sub(" ", value or "")
    return re.sub(r"\s+", " ", text).strip()


def parse_attendance_count(raw: str | int | float | None) -> int | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        return int(raw)
    text = str(raw).strip().replace(",", "")
    if not text:
        return None
    match = _ATTENDANCE_RE.search(text)
    if not match:
        digits = re.sub(r"[^\d]", "", text)
        return int(digits) if digits else None
    num = float(match.group(1).replace(",", "").replace(" ", ""))
    suffix = (match.group(2) or "").lower()
    if suffix == "k":
        num *= 1_000
    elif suffix == "m":
        num *= 1_000_000
    return int(num)


def parse_money_amount(raw: str | int | float | None) -> float | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        return float(raw)
    text = str(raw).strip()
    if not text:
        return None
    # Range like "Est $15K - $250K" — take the lower bound for budget estimate
    if "-" in text:
        text = text.split("-", 1)[0].strip()
    match = _CURRENCY_RE.search(text.replace(",", ""))
    if not match:
        return None
    num = float(match.group(1))
    suffix = (match.group(2) or "").lower()
    if suffix == "k":
        num *= 1_000
    elif suffix == "m":
        num *= 1_000_000
    return num


def _title_location(value: str) -> str:
    cleaned = (value or "").strip()
    if not cleaned:
        return ""
    if cleaned.isupper() and len(cleaned) <= 4:
        return cleaned
    return cleaned.title()


def _enriched(entry: EventDirectoryEntry) -> dict[str, Any]:
    payload = entry.payload or {}
    enriched = payload.get("enriched")
    return enriched if isinstance(enriched, dict) else {}


def _description_lines(entry: EventDirectoryEntry) -> list[str]:
    payload = entry.payload or {}
    lines: list[str] = []
    if entry.short_description:
        lines.append(entry.short_description.strip())
    event_desc = payload.get("event_description") or payload.get("Event Description")
    if event_desc:
        stripped = strip_html(str(event_desc))
        if stripped and stripped not in lines:
            lines.append(stripped[:4000])
    if entry.organiser_name:
        lines.append(f"Organiser: {entry.organiser_name}")
    if entry.event_url:
        lines.append(f"Event website: {entry.event_url}")
    if entry.ticket_url:
        lines.append(f"Tickets: {entry.ticket_url}")
    if entry.industry:
        lines.append(f"Industry: {entry.industry}")
    if entry.audience_segment:
        lines.append(f"Audience: {entry.audience_segment}")
    return lines


def _resolve_location(entry: EventDirectoryEntry, enriched: dict[str, Any]) -> dict[str, str]:
    city = _title_location(str(enriched.get("city") or ""))
    country = _title_location(str(enriched.get("country") or ""))
    if city or country:
        return {
            "venue_name": "",
            "city": city[:100],
            "state": str(enriched.get("state") or "")[:100],
            "country": country[:100],
        }
    location = _title_location(entry.location or "")
    return {
        "venue_name": location[:255] if location else "",
        "city": location[:100] if location else "",
        "state": "",
        "country": "",
    }


def _resolve_budget(entry: EventDirectoryEntry, enriched: dict[str, Any]) -> float:
    for key in (
        "estimated_booth_budget_usd",
        "ticket_price_usd",
        "sponsor_price_from_usd",
    ):
        val = enriched.get(key)
        if isinstance(val, (int, float)) and val > 0:
            return float(val)

    payload = entry.payload or {}
    for col in (
        "Sponsor Price From",
        "Ticket Price / Entry",
        "Avg Deal Closed",
    ):
        parsed = parse_money_amount(payload.get(col))
        if parsed and parsed > 0:
            return parsed
    return 0.0


def _resolve_expected_leads(entry: EventDirectoryEntry, enriched: dict[str, Any]) -> int:
    for key in ("expected_attendance_max", "expected_attendance_min"):
        val = enriched.get(key)
        if isinstance(val, (int, float)) and val > 0:
            return int(val)

    payload = entry.payload or {}
    for col in ("Projected Attendees", "Confirmed Attendees"):
        parsed = parse_attendance_count(payload.get(col))
        if parsed and parsed > 0:
            return parsed
    return 0


def map_directory_entry_to_event_data(
    entry: EventDirectoryEntry,
    user_email: str,
) -> dict[str, Any]:
    """Shape EventSerializer fields from a curated directory row."""
    enriched = _enriched(entry)
    location = _resolve_location(entry, enriched)
    budget = _resolve_budget(entry, enriched)
    expected_leads = _resolve_expected_leads(entry, enriched)

    start_date = entry.start_date
    end_date = entry.end_date
    if not start_date and enriched.get("start_date"):
        start_date = enriched.get("start_date")
    if not end_date and enriched.get("end_date"):
        end_date = enriched.get("end_date")

    return {
        "name": (entry.name or "Untitled event")[:255],
        "description": "\n\n".join(_description_lines(entry)),
        "start_date": start_date.isoformat() if start_date else None,
        "end_date": end_date.isoformat() if end_date else None,
        "timezone": "UTC",
        "venue_name": location["venue_name"],
        "city": location["city"],
        "state": location["state"],
        "country": location["country"],
        "map_link": "",
        "cover_image": (entry.logo_url or "")[:1000],
        "allocated_budget": budget,
        "expected_leads": expected_leads,
        "expected_demo_bookings": 0,
        "expected_revenue": 0,
        "status": "active",
        "organizer": [user_email] if user_email else [],
        "invited_users": [],
        "custom_fields_data": {
            "directory_entry_id": str(entry.id),
            "directory_entry_slug": entry.slug,
            "event_format": entry.format or enriched.get("format_normalized") or "",
            "event_industry": entry.industry or enriched.get("industry_normalized") or "",
            "audience_segment": entry.audience_segment or "",
            "price_bracket": entry.price_bracket or "",
            "event_url": entry.event_url or "",
            "ticket_url": entry.ticket_url or "",
            "organiser_name": entry.organiser_name or "",
            "event_dates_raw": entry.event_dates_raw or "",
        },
    }


def apply_enriched_to_entry_fields(
    fields: dict[str, Any],
    enriched: dict[str, Any],
) -> dict[str, Any]:
    """Merge AI/rule enrichment into row fields before save."""
    if not enriched:
        return fields

    payload = dict(fields.get("payload") or {})
    payload["enriched"] = enriched
    fields = {**fields, "payload": payload}

    from datetime import date as date_cls

    def _parse_date(val):
        if not val:
            return None
        if isinstance(val, date_cls):
            return val
        try:
            return date_cls.fromisoformat(str(val)[:10])
        except ValueError:
            return None

    if not fields.get("start_date"):
        fields["start_date"] = _parse_date(enriched.get("start_date"))
    if not fields.get("end_date"):
        fields["end_date"] = _parse_date(enriched.get("end_date"))

    city = enriched.get("city")
    if city and not fields.get("location"):
        fields["location"] = str(city)[:255]
    elif city and fields.get("location"):
        loc = str(fields["location"]).lower()
        if str(city).lower() not in loc:
            fields["location"] = f"{fields['location']}, {city}"[:255]

    return fields
