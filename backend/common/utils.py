"""Utility functions for accounts app."""
import secrets
import string
from datetime import timedelta

from django.conf import settings
from django.core.signing import BadSignature, TimestampSigner
from django.utils import timezone


def generate_otp_code(length=6):
    """Generate a random OTP code."""
    return ''.join(secrets.choice(string.digits) for _ in range(length))


def create_password_reset_token(user):
    """Create a time-limited password reset token."""
    signer = TimestampSigner()
    return signer.sign(str(user.id))


def verify_password_reset_token(token, max_age=3600):
    """Verify and extract user ID from password reset token."""
    signer = TimestampSigner()
    try:
        user_id = signer.unsign(token, max_age=max_age)
        return user_id
    except BadSignature:
        return None


def get_client_ip(request, *, require_routable: bool = False) -> str | None:
    """
    The client IP behind IPWARE_TRUSTED_PROXY_COUNT trusted proxies.

    Each trusted proxy (Railway/Render's edge) appends the address it saw to
    X-Forwarded-For, so the real client is the Nth entry from the right;
    anything further left was sent by the client and can be forged. With no
    trusted proxies, or no header, REMOTE_ADDR is used.
    """
    import ipaddress

    trusted = max(0, int(getattr(settings, 'IPWARE_TRUSTED_PROXY_COUNT', 1) or 0))
    hops = [h.strip() for h in (request.META.get('HTTP_X_FORWARDED_FOR') or '').split(',') if h.strip()]
    candidates = []
    if trusted and hops:
        candidates.append(hops[-trusted] if len(hops) >= trusted else hops[0])
    candidates.append(request.META.get('REMOTE_ADDR') or '')
    for raw in candidates:
        try:
            ip = ipaddress.ip_address(raw.strip())
        except ValueError:
            continue
        if require_routable and not ip.is_global:
            return None
        return str(ip)
    return None


def get_user_agent(request):
    """Get user agent from request."""
    return request.META.get('HTTP_USER_AGENT', '')
