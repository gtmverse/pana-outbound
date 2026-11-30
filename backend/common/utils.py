"""Utility functions for accounts app."""
import secrets
import string
from datetime import timedelta

from django.conf import settings
from django.core.signing import BadSignature, TimestampSigner
from django.utils import timezone
from ipware import get_client_ip as ipware_get_client_ip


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
    Return the client IP behind trusted proxies (django-ipware v3 settings).

    Uses IPWARE_TRUSTED_PROXY_COUNT from Django settings so spoofed leftmost
    X-Forwarded-For values are ignored on Railway/Render.
    """
    client_ip, is_routable = ipware_get_client_ip(request)
    if not client_ip:
        return None
    if require_routable and not is_routable:
        return None
    return str(client_ip)


def get_user_agent(request):
    """Get user agent from request."""
    return request.META.get('HTTP_USER_AGENT', '')
