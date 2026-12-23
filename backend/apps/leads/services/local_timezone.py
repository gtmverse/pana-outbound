"""A prospect's own time zone, from enrichment data.

Prefers the IANA zone the data provider gives (e.g. Apollo's `time_zone`);
otherwise falls back to the country when the country has one main zone.
Countries spanning several zones (US, Canada, Brazil, Australia, Russia...)
get no fallback, since a wrong guess can be hours off.
"""

from __future__ import annotations

import zoneinfo

COUNTRY_ZONES = {
    "united kingdom": "Europe/London", "uk": "Europe/London", "england": "Europe/London",
    "ireland": "Europe/Dublin",
    "india": "Asia/Kolkata",
    "germany": "Europe/Berlin", "france": "Europe/Paris", "spain": "Europe/Madrid",
    "italy": "Europe/Rome", "netherlands": "Europe/Amsterdam", "belgium": "Europe/Brussels",
    "switzerland": "Europe/Zurich", "austria": "Europe/Vienna", "sweden": "Europe/Stockholm",
    "norway": "Europe/Oslo", "denmark": "Europe/Copenhagen", "finland": "Europe/Helsinki",
    "poland": "Europe/Warsaw", "portugal": "Europe/Lisbon", "czech republic": "Europe/Prague",
    "czechia": "Europe/Prague", "romania": "Europe/Bucharest", "greece": "Europe/Athens",
    "israel": "Asia/Jerusalem", "united arab emirates": "Asia/Dubai", "saudi arabia": "Asia/Riyadh",
    "singapore": "Asia/Singapore", "japan": "Asia/Tokyo", "south korea": "Asia/Seoul",
    "philippines": "Asia/Manila", "vietnam": "Asia/Ho_Chi_Minh", "thailand": "Asia/Bangkok",
    "malaysia": "Asia/Kuala_Lumpur", "hong kong": "Asia/Hong_Kong", "taiwan": "Asia/Taipei",
    "pakistan": "Asia/Karachi", "bangladesh": "Asia/Dhaka", "sri lanka": "Asia/Colombo",
    "new zealand": "Pacific/Auckland", "south africa": "Africa/Johannesburg",
    "nigeria": "Africa/Lagos", "kenya": "Africa/Nairobi", "egypt": "Africa/Cairo",
    "argentina": "America/Argentina/Buenos_Aires", "colombia": "America/Bogota",
    "chile": "America/Santiago", "peru": "America/Lima",
}


def valid_zone(name: str | None) -> str:
    """The name if it's a real IANA zone, else ''."""
    name = (name or "").strip()
    if not name or "/" not in name:
        return ""
    try:
        zoneinfo.ZoneInfo(name)
    except (zoneinfo.ZoneInfoNotFoundError, ValueError):
        return ""
    return name


def resolve(zone: str | None, country: str | None = None) -> str:
    """Best-known IANA zone for a person, or '' when unknown."""
    return valid_zone(zone) or COUNTRY_ZONES.get((country or "").strip().lower(), "")
