"""GeoIP lookup and IP anonymization for visitor capture."""

from __future__ import annotations

import ipaddress
import os
from pathlib import Path

from django.conf import settings

_reader = None


def _get_reader():
    global _reader
    if _reader is not None:
        return _reader
    db_path = getattr(settings, "GEOIP_DB_PATH", None) or os.environ.get(
        "GEOIP_DB_PATH", ""
    )
    if not db_path:
        base = Path(settings.BASE_DIR)
        candidate = base / "geoip" / "GeoLite2-City.mmdb"
        if candidate.exists():
            db_path = str(candidate)
    if not db_path or not Path(db_path).exists():
        return None
    try:
        import geoip2.database

        _reader = geoip2.database.Reader(db_path)
    except Exception:
        return None
    return _reader


def resolve_ip_geo(ip: str | None) -> dict[str, str]:
    """
    Resolve city, state, and country for an IP using GeoLite2-City.

    Returns dict with keys city, state, country (empty strings on miss).
    """
    empty = {"city": "", "state": "", "country": ""}
    if not ip:
        return empty
    try:
        addr = ipaddress.ip_address(str(ip).strip())
        if addr.is_private or addr.is_loopback or addr.is_reserved:
            return empty
    except ValueError:
        return empty

    reader = _get_reader()
    if not reader:
        return empty
    try:
        record = reader.city(ip)
        state = ""
        if record.subdivisions:
            most = record.subdivisions.most_specific
            if most and most.name:
                state = most.name
        return {
            "city": record.city.name or "",
            "state": state,
            "country": record.country.name or "",
        }
    except Exception:
        return empty


def anonymize_ip(ip: str | None) -> str | None:
    """
    Reduce IP to location-grade precision (not exact visitor address).

    IPv4: zero last octet. IPv6: keep first 48 bits.
    """
    if not ip:
        return None
    try:
        addr = ipaddress.ip_address(str(ip).strip())
    except ValueError:
        return None
    if isinstance(addr, ipaddress.IPv4Address):
        parts = str(addr).split(".")
        parts[-1] = "0"
        return ".".join(parts)
    network = ipaddress.IPv6Network(f"{addr}/48", strict=False)
    return str(network.network_address)
