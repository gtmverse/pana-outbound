from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

import requests
from django.conf import settings


def _origin_for_share_host(host: str) -> str:
    """Build share app origin from hostname[:port] or full URL."""
    raw = (host or "").strip().rstrip("/")
    if not raw:
        return ""
    if raw.startswith(("http://", "https://")):
        return raw
    if raw.startswith("localhost") or raw.startswith("127.0.0.1"):
        return f"http://{raw}"
    return f"https://{raw}"


# Public alias — used by workspace public-origin helpers.
origin_for_public_host = _origin_for_share_host


def get_public_share_base_url() -> str:
    share = (getattr(settings, "SHARE_DOMAIN", None) or "").strip()
    if share:
        return _origin_for_share_host(share)
    public = (getattr(settings, "PUBLIC_BASE_DOMAIN", None) or "").strip()
    if public:
        return _origin_for_share_host(public)
    # Never fall back to API_BASE_URL: the API serves no share pages (/qr, /badge,
    # /exhibitor...), and in DEBUG it defaults to localhost:8000, which broke every
    # share link locally. Without a share domain, use the local share app.
    return "http://localhost:3001"


def build_qr_public_url(slug: str) -> str:
    return f"{get_public_share_base_url()}/qr/{slug}"


def build_badge_public_url(
    event_id: str,
    lead_slug: str,
    workspace=None,
) -> str:
    """Public attendee pass page: /badge/{event_id}/{lead_slug}."""
    event_key = (str(event_id) if event_id else "").strip()
    slug = (lead_slug or "").strip()
    if not event_key or not slug:
        return ""
    if workspace is not None:
        from apps.workspaces.services.public_host import get_workspace_share_base_url

        base = get_workspace_share_base_url(workspace)
    else:
        base = get_public_share_base_url()
    return f"{base.rstrip('/')}/badge/{event_key}/{slug}"


def get_api_public_base_url() -> str:
    """Base URL for unauthenticated API routes (email image src, webhooks)."""
    api_base = (getattr(settings, "API_BASE_URL", None) or "").strip().rstrip("/")
    if api_base:
        return api_base
    return "http://localhost:8000"


def build_badge_qr_public_url(event_id: str, lead_slug: str) -> str:
    """HTTPS URL that returns a PNG QR code for the attendee pass."""
    event_key = (str(event_id) if event_id else "").strip()
    slug = (lead_slug or "").strip()
    if not event_key or not slug:
        return ""
    return (
        f"{get_api_public_base_url()}/api/public/badges/"
        f"{event_key}/{slug}/qr/"
    )


def append_utm(
    destination: str,
    campaign: str,
    qr_type: str,
    *,
    qr_slug: str | None = None,
    activation_id: str | None = None,
) -> str:
    """Append QR UTMs + optional activity attribution params for form destinations."""
    utm = {
        "utm_source": "pana",
        "utm_medium": "qr",
        "utm_campaign": campaign,
        "utm_content": qr_type.lower(),
    }
    if qr_slug:
        utm["qr_slug"] = qr_slug
    if activation_id:
        utm["activation_id"] = str(activation_id)
    parsed = urlparse(destination)
    params = parse_qs(parsed.query)
    for key, value in utm.items():
        params[key] = [value]
    new_qs = urlencode({k: v[0] for k, v in params.items()})
    return urlunparse(parsed._replace(query=new_qs))


def send_vip_alert(lead, qr_code) -> None:
    webhook_url = getattr(settings, "SLACK_VIP_ALERT_WEBHOOK", None)
    if not webhook_url:
        return
    tier = (lead.custom_fields_data or {}).get("tier", "VIP")
    payload = {
        "text": (
            f"*VIP Scan Alert*\n"
            f"*{lead.display_name}* scanned *{qr_code.label}*\n"
            f"Company: {lead.company or '—'}\n"
            f"Tier: {tier}"
        )
    }
    try:
        requests.post(webhook_url, json=payload, timeout=3)
    except Exception:
        pass
