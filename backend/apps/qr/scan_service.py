from django.db import transaction
from django.utils import timezone
from user_agents import parse as parse_ua

from apps.leads.models import Lead
from apps.leads.services.ip_geo import apply_capture_ip_to_lead

from common.geoip import anonymize_ip, resolve_ip_geo
from common.utils import get_client_ip

from .models import QRCode, QRScan
from .utils import append_utm, send_vip_alert


def get_qr_or_none(slug: str):
    try:
        return QRCode.objects.select_related(
            "event__workspace", "activation", "activation__touchpoint_type"
        ).get(slug=slug)
    except QRCode.DoesNotExist:
        return None


def qr_redirect_blocked_reason(qr: QRCode) -> str | None:
    if not qr.is_enabled:
        return "disabled"
    if qr.expires_at and qr.expires_at < timezone.now():
        return "expired"
    if qr.max_scans and qr.scans.count() >= qr.max_scans:
        qr.is_enabled = False
        qr.save(update_fields=["is_enabled"])
        return "max_scans"
    return None


def _qr_redirect_blocked_reason_locked(qr: QRCode) -> str | None:
    """Check scan limits on a row already locked with select_for_update()."""
    if not qr.is_enabled:
        return "disabled"
    if qr.expires_at and qr.expires_at < timezone.now():
        return "expired"
    if qr.max_scans and qr.scans.count() >= qr.max_scans:
        qr.is_enabled = False
        qr.save(update_fields=["is_enabled"])
        return "max_scans"
    return None


def record_qr_scan(request, qr: QRCode, *, lead=None) -> QRScan:
    ip = get_client_ip(request)
    ua_string = request.META.get("HTTP_USER_AGENT", "")
    ua = parse_ua(ua_string)
    device = (
        "mobile"
        if ua.is_mobile
        else ("tablet" if ua.is_tablet else "desktop")
    )
    geo = resolve_ip_geo(ip)
    city = geo.get("city") or None
    country = geo.get("country") or None
    stored_ip = anonymize_ip(ip)
    is_unique = not QRScan.objects.filter(qr_code=qr, ip_address=stored_ip).exists()

    return QRScan.objects.create(
        qr_code=qr,
        ip_address=stored_ip,
        city=city,
        country=country,
        device_type=device,
        browser=ua.browser.family,
        os=ua.os.family,
        lead=lead,
        is_unique=is_unique,
    )


def _check_blocked_under_lock(qr_id) -> str | None:
    """Atomically read scan limits without inserting a scan."""
    with transaction.atomic():
        locked_qr = QRCode.objects.select_for_update().get(pk=qr_id)
        return _qr_redirect_blocked_reason_locked(locked_qr)


def _record_scan_under_lock(request, qr_id, *, lead=None) -> tuple[str | None, QRScan | None]:
    """
    Atomically verify scan limits and insert a scan row.
    Returns (blocked_reason, scan).
    """
    with transaction.atomic():
        locked_qr = QRCode.objects.select_for_update().get(pk=qr_id)
        blocked = _qr_redirect_blocked_reason_locked(locked_qr)
        if blocked:
            return blocked, None
        scan = record_qr_scan(request, locked_qr, lead=lead)
        return None, scan


def process_qr_scan(request, slug: str) -> dict:
    """
    Record scan and return action payload for public redirect.
    Returns: { action: 'not_found'|'gate'|'redirect', url?, label?, slug? }
    """
    qr = get_qr_or_none(slug)
    if not qr:
        return {"action": "not_found"}

    blocked, _scan = _record_scan_under_lock(request, qr.pk)
    if blocked == "expired":
        return {"action": "expired"}
    if blocked:
        return {"action": "not_found"}

    if qr.gated:
        return {
            "action": "gate",
            "slug": qr.slug,
            "label": qr.label,
        }

    dest = append_utm(
        qr.destination,
        campaign=str(qr.event_id),
        qr_type=qr.type,
        qr_slug=qr.slug,
        activation_id=str(qr.activation_id) if qr.activation_id else None,
    )
    return {"action": "redirect", "url": dest}


def process_gate_submit(request, slug: str, email: str) -> dict:
    from .services import create_lead_from_qr_email

    qr = get_qr_or_none(slug)
    if not qr or not qr.gated or not qr.is_enabled:
        return {"action": "not_found"}

    blocked = _check_blocked_under_lock(qr.pk)
    if blocked:
        return {"action": "not_found" if blocked != "expired" else "expired"}

    try:
        lead = create_lead_from_qr_email(qr, email)
    except ValueError as exc:
        return {"action": "error", "message": str(exc)}

    apply_capture_ip_to_lead(lead, request)
    link_lead_to_latest_scan(qr.id, lead)

    if (lead.custom_fields_data or {}).get("tier") == "VIP":
        send_vip_alert(lead, qr)

    dest = append_utm(
        qr.destination,
        campaign=str(qr.event_id),
        qr_type=qr.type,
        qr_slug=qr.slug,
        activation_id=str(qr.activation_id) if qr.activation_id else None,
    )
    return {"action": "redirect", "url": dest, "lead_id": str(lead.id)}


def link_lead_to_latest_scan(qr_code_id, lead: Lead):
    scan = (
        QRScan.objects.filter(qr_code_id=qr_code_id, lead__isnull=True)
        .order_by("-scanned_at")
        .first()
    )
    if scan:
        scan.lead = lead
        scan.save(update_fields=["lead"])
