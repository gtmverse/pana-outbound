"""Single-use signup handoff from the marketing site into an app session."""

from __future__ import annotations

import secrets

from django.core.cache import cache

HANDOFF_TTL_SECONDS = 90
MARKETING_ORIGINS = frozenset({
    "https://pana.space",
    "https://www.pana.space",
})

_CACHE_PREFIX = "signup_handoff:"


def marketing_site_request(request) -> bool:
    origin = (request.headers.get("Origin") or "").strip().rstrip("/")
    return origin in MARKETING_ORIGINS


def issue_signup_handoff(*, user_id) -> str:
    code = secrets.token_urlsafe(32)
    cache.set(
        _cache_key(code),
        {"user_id": str(user_id)},
        timeout=HANDOFF_TTL_SECONDS,
    )
    return code


def redeem_signup_handoff(code: str):
    """
    Return the stored payload and consume the code.

    Returns (payload, error_code). error_code is HANDOFF_INVALID.
    """
    normalized = _normalize_code(code)
    if normalized is None:
        return None, "HANDOFF_INVALID"

    key = _cache_key(normalized)
    payload = cache.get(key)
    if not isinstance(payload, dict) or not payload.get("user_id"):
        return None, "HANDOFF_INVALID"

    consumed_key = f"{key}:used"
    if not cache.add(consumed_key, "1", timeout=HANDOFF_TTL_SECONDS):
        cache.delete(key)
        return None, "HANDOFF_INVALID"

    cache.delete(key)
    return payload, None


def _normalize_code(raw) -> str | None:
    if not isinstance(raw, str):
        return None
    code = raw.strip()
    if not code or len(code) > 128:
        return None
    return code


def _cache_key(code: str) -> str:
    return f"{_CACHE_PREFIX}{code}"
