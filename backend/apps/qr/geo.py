import os
from pathlib import Path

from common.geoip import resolve_ip_geo


def get_geo(ip: str) -> tuple[str | None, str | None]:
    """Backward-compatible city/country tuple for QR scans."""
    geo = resolve_ip_geo(ip)
    city = geo.get("city") or None
    country = geo.get("country") or None
    return city, country
