"""Fill empty discovery fields from a page that was already fetched."""

from __future__ import annotations

import re
from urllib.parse import urljoin, urlparse

_EVENT_TYPES = {
    "Event",
    "BusinessEvent",
    "EducationEvent",
    "ExhibitionEvent",
    "Festival",
    "FoodEvent",
    "MusicEvent",
    "SaleEvent",
    "SocialEvent",
    "SportsEvent",
    "TheaterEvent",
    "VisualArtsEvent",
    "ChildrensEvent",
    "ComedyEvent",
    "DanceEvent",
    "LiteraryEvent",
    "ScreeningEvent",
}
_LOGOISH = ("sponsor", "partner", "logo", "-group", "/partners/")
_CURRENCY = {"GBP": "£", "USD": "$", "EUR": "€", "INR": "₹"}


def enrich_from_page(row_fields: dict, page) -> tuple[dict, dict]:
    """Fill empty fields only. Page text replaces a short model description."""
    fields = dict(row_fields or {})
    sources: dict[str, str] = {}
    if page is None or getattr(page, "error", "") in ("blocked_url", "empty_url", "dns_error"):
        return fields, sources

    event = _first_event(getattr(page, "jsonld", None) or [])
    org = _first_type(getattr(page, "jsonld", None) or [], "Organization")
    page_url = getattr(page, "url_final", "") or getattr(page, "url_original", "")

    description = _text(event.get("description") if event else "")
    description_source = "jsonld.description" if description else ""
    if not description:
        description = _text(getattr(page, "og_description", ""))
        description_source = "og:description" if description else ""
    if not description:
        description = _text(getattr(page, "meta_description", ""))
        description_source = "meta:description" if description else ""
    current = _text(fields.get("description"))
    if description and (not current or len(current) < 80):
        fields["description"] = description[:1200]
        sources["description"] = description_source

    if event and not _text(fields.get("venue", {}).get("name") if isinstance(fields.get("venue"), dict) else ""):
        location = event.get("location") if isinstance(event.get("location"), dict) else {}
        address = location.get("address") if isinstance(location.get("address"), dict) else {}
        venue = dict(fields.get("venue") or {}) if isinstance(fields.get("venue"), dict) else {}
        name = _text(location.get("name"))
        if name and not _text(venue.get("name")):
            venue["name"] = name[:255]
            sources["venue.name"] = "jsonld.location.name"
        for src, dest in (
            ("streetAddress", "address"),
            ("addressLocality", "city"),
            ("addressRegion", "state"),
            ("addressCountry", "country"),
        ):
            value = address.get(src)
            if isinstance(value, dict):
                value = value.get("name") or value.get("@id") or ""
            value = _text(value)
            if value and not _text(venue.get(dest)):
                venue[dest] = value[:255]
                sources[f"venue.{dest}"] = f"jsonld.address.{src}"
        fields["venue"] = venue

    organizer = event.get("organizer") if event and isinstance(event.get("organizer"), dict) else {}
    org_name = _text(organizer.get("name")) or _text(org.get("name") if org else "")
    org_url = _https(organizer.get("url") or (org.get("url") if org else ""), page_url)
    org_source = "jsonld.organizer" if _text(organizer.get("name")) else "jsonld.organization"
    if org_name and not _text(fields.get("organizer_name")):
        fields["organizer_name"] = org_name[:255]
        sources["organizer_name"] = org_source
    if org_url and not _text(fields.get("organizer_url")):
        fields["organizer_url"] = org_url
        sources["organizer_url"] = org_source

    mode = _text(event.get("eventAttendanceMode") if event else "")
    fmt = _format_from_mode(mode)
    if fmt and not _text(fields.get("format")):
        fields["format"] = fmt
        sources["format"] = "jsonld.eventAttendanceMode"

    capacity = _int_or_none(event.get("maximumAttendeeCapacity") if event else None)
    if capacity and fields.get("audience_size") in (None, "", 0):
        fields["audience_size"] = capacity
        sources["audience_size"] = "jsonld.maximumAttendeeCapacity"

    offers = _offers(event.get("offers") if event else None)
    ticket = fields.get("ticket_price") if isinstance(fields.get("ticket_price"), dict) else {}
    if offers and not _ticket_known(ticket):
        fields["ticket_price"] = offers
        sources["ticket_price"] = "jsonld.offers"

    speakers = _speakers(event.get("performer") if event else None)
    if speakers and not fields.get("speakers_highlight"):
        fields["speakers_highlight"] = speakers[:5]
        sources["speakers_highlight"] = "jsonld.performer"

    image, image_source = _choose_image(
        event_image=_image_url(event.get("image") if event else None, page_url),
        og_image=_https(getattr(page, "og_image", ""), page_url),
        twitter_image=_https(getattr(page, "twitter_image", ""), page_url),
        page_url=page_url,
        event_name=_text(fields.get("event_name") or (event.get("name") if event else "")),
    )
    current_image = _text(fields.get("image_url"))
    if image and (not current_image or fields.get("image_failed")):
        fields["image_url"] = image
        sources["image_url"] = image_source

    return fields, sources


def _first_event(blocks: list) -> dict | None:
    for block in blocks:
        if not isinstance(block, dict):
            continue
        types = _types(block)
        if any(item in _EVENT_TYPES or item.endswith("Event") for item in types):
            if "EventStatusType" in types:
                continue
            return block
    return None


def _first_type(blocks: list, wanted: str) -> dict | None:
    for block in blocks:
        if isinstance(block, dict) and wanted in _types(block):
            return block
    return None


def _types(node: dict) -> list[str]:
    raw = node.get("@type")
    if isinstance(raw, list):
        return [str(item) for item in raw]
    if raw:
        return [str(raw)]
    return []


def _text(value) -> str:
    if isinstance(value, dict):
        value = value.get("name") or value.get("text") or ""
    return re.sub(r"\s+", " ", str(value or "")).strip()


def _int_or_none(value):
    if value in (None, ""):
        return None
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def _https(url, base: str) -> str:
    raw = _text(url)
    if not raw:
        return ""
    absolute = urljoin(base or "", raw)
    parsed = urlparse(absolute)
    if parsed.scheme != "https" or not parsed.netloc:
        return ""
    return absolute[:1000]


def _image_url(value, base: str) -> str:
    if isinstance(value, list):
        for item in value:
            found = _image_url(item, base)
            if found:
                return found
        return ""
    if isinstance(value, dict):
        return _https(value.get("url") or value.get("contentUrl") or "", base)
    return _https(value, base)


def _same_site(image_url: str, page_url: str) -> bool:
    image_host = (urlparse(image_url).hostname or "").lower().removeprefix("www.")
    page_host = (urlparse(page_url).hostname or "").lower().removeprefix("www.")
    if not image_host or not page_host:
        return False
    return (
        image_host == page_host
        or image_host.endswith("." + page_host)
        or page_host.endswith("." + image_host)
    )


def _looks_like_logo(url: str) -> bool:
    path = (urlparse(url).path or "").lower()
    return any(bit in path for bit in _LOGOISH)


def _matches_event_name(url: str, event_name: str) -> bool:
    path = (urlparse(url).path or "").lower().replace("-", " ").replace("_", " ")
    tokens = [t for t in re.findall(r"[a-z0-9]+", (event_name or "").lower()) if len(t) >= 4]
    return any(token in path for token in tokens)


def _choose_image(*, event_image, og_image, twitter_image, page_url, event_name) -> tuple[str, str]:
    if event_image and _same_site(event_image, page_url):
        return event_image, "jsonld.image"
    if event_image and not _looks_like_logo(event_image):
        return event_image, "jsonld.image"
    social = og_image or twitter_image
    source = "og:image" if og_image else "twitter:image"
    if not social or not _same_site(social, page_url):
        return "", ""
    if not _looks_like_logo(social):
        return social, source
    if _matches_event_name(social, event_name):
        return social, source
    return "", ""


def _format_from_mode(mode: str) -> str:
    lowered = mode.lower()
    if "mixed" in lowered:
        return "hybrid"
    if "online" in lowered:
        return "virtual"
    if "offline" in lowered:
        return "in_person"
    return ""


def _offers(raw) -> dict | None:
    if isinstance(raw, list):
        raw = raw[0] if raw else None
    if not isinstance(raw, dict):
        return None
    currency = _text(raw.get("priceCurrency"))[:8]
    low = _number(raw.get("lowPrice"))
    high = _number(raw.get("highPrice"))
    price = _number(raw.get("price"))
    if low is None:
        low = price
    if high is None:
        high = price
    is_free = True if low == 0 else None
    if low is None and high is None and is_free is None:
        return None
    return {
        "from": low,
        "to": high,
        "currency": currency,
        "is_free": is_free,
        "detail": "",
    }


def _number(value):
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _speakers(raw) -> list[str]:
    if isinstance(raw, dict):
        raw = [raw]
    if not isinstance(raw, list):
        return []
    names = []
    for item in raw:
        name = _text(item.get("name") if isinstance(item, dict) else item)
        if name:
            names.append(name[:80])
    return names


def _ticket_known(ticket: dict) -> bool:
    if not ticket:
        return False
    return ticket.get("from") not in (None, "") or ticket.get("is_free") is True


def ticket_label(ticket: dict | None) -> tuple[str, str]:
    if not isinstance(ticket, dict):
        return "", ""
    currency = str(ticket.get("currency") or "")
    symbol = _CURRENCY.get(currency, f"{currency} " if currency else "")
    detail = str(ticket.get("detail") or "")[:255]
    if ticket.get("is_free") is True or ticket.get("from") == 0:
        return "Free", detail
    low = ticket.get("from")
    high = ticket.get("to")
    if low in (None, ""):
        return "", detail
    amount = int(low) if float(low).is_integer() else low
    entry = f"From {symbol}{amount}"
    if high not in (None, "") and high != low and not detail:
        high_amount = int(high) if float(high).is_integer() else high
        detail = f"Up to {symbol}{high_amount}"
    return entry[:255], detail


def short_description(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    if not cleaned:
        return ""
    match = re.match(r"^.*?[.!?](?:\s|$)", cleaned)
    sentence = (match.group(0) if match else cleaned).strip()
    # "Dr." is a full stop, but it is not a sentence. Keep reading until 40 characters.
    if len(sentence) >= 40:
        if len(sentence) <= 200:
            return sentence
        clipped = sentence[:200].strip()
        if " " in clipped:
            clipped = clipped.rsplit(" ", 1)[0]
        return clipped.strip()
    clipped = cleaned[:200].strip()
    if len(cleaned) > 200 and " " in clipped:
        clipped = clipped.rsplit(" ", 1)[0]
    return clipped.strip()
