"""URL validation helpers for user-controlled redirect and external links."""
from urllib.parse import urlparse

from rest_framework import serializers


def is_safe_http_url(value: str) -> bool:
    if not value or not isinstance(value, str):
        return False
    try:
        parsed = urlparse(value.strip())
    except ValueError:
        return False
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def validate_redirect_url(value):
    if not value:
        return value
    if not is_safe_http_url(value):
        raise serializers.ValidationError("Only http/https redirect URLs are allowed.")
    return value.strip()
