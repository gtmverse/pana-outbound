"""Apply IP-derived geo to leads on public capture paths."""

from __future__ import annotations

from django.utils import timezone

from common.geoip import anonymize_ip, resolve_ip_geo
from common.utils import get_client_ip


def apply_capture_ip_to_lead(lead, request) -> None:
    """
    Resolve visitor geo from the request IP and persist on the lead.

    Stores anonymized capture_ip plus ip_city/ip_state/ip_country.
    Does not overwrite contact city/state/country fields or an existing
    non-IP location_source (e.g. contact-provided location).
    """
    ip = get_client_ip(request)
    if not ip:
        return

    geo = resolve_ip_geo(ip)
    lead.capture_ip = anonymize_ip(ip)
    lead.ip_city = geo.get("city") or ""
    lead.ip_state = geo.get("state") or ""
    lead.ip_country = geo.get("country") or ""
    update_fields = [
        "capture_ip",
        "ip_city",
        "ip_state",
        "ip_country",
        "geo_resolved_at",
        "updated_at",
    ]
    # Keep contact/event/crm/etc. as the primary location source when already set.
    if not lead.location_source or lead.location_source == "ip":
        lead.location_source = "ip"
        update_fields.append("location_source")
    lead.geo_resolved_at = timezone.now()
    lead.save(update_fields=update_fields)
