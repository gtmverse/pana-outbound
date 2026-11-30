"""Single-use signup handoff into the Olai or Events app session."""

from __future__ import annotations

import secrets

from django.core.cache import cache

HANDOFF_TTL_SECONDS = 90
HANDOFF_APP_OLAI = "olai"
HANDOFF_APP_EVENTS = "events"
VALID_HANDOFF_APPS = frozenset({HANDOFF_APP_OLAI, HANDOFF_APP_EVENTS})
MARKETING_ORIGINS = frozenset({
    "https://pana.space",
    "https://www.pana.space",
})

_CACHE_PREFIX = "signup_handoff:"


def marketing_site_request(request) -> bool:
    origin = (request.headers.get("Origin") or "").strip().rstrip("/")
    return origin in MARKETING_ORIGINS


def issue_signup_handoff(*, user_id, plan_segment: str) -> str:
    code = secrets.token_urlsafe(32)
    cache.set(
        _cache_key(code),
        {
            "user_id": str(user_id),
            "plan_segment": plan_segment,
        },
        timeout=HANDOFF_TTL_SECONDS,
    )
    return code


def redeem_signup_handoff(code: str, *, app: str):
    """
    Return the stored payload and consume the code.

    A mismatched app does not consume the code, so the browser can still
    open the correct host before the code expires.
    Returns (payload, error_code). error_code is HANDOFF_INVALID or HANDOFF_WRONG_APP.
    """
    normalized = _normalize_code(code)
    if normalized is None or app not in VALID_HANDOFF_APPS:
        return None, "HANDOFF_INVALID"

    key = _cache_key(normalized)
    payload = cache.get(key)
    if not isinstance(payload, dict) or not payload.get("user_id"):
        return None, "HANDOFF_INVALID"

    segment = payload.get("plan_segment") or "individual"
    expected = HANDOFF_APP_EVENTS if segment == "team" else HANDOFF_APP_OLAI
    if app != expected:
        return None, "HANDOFF_WRONG_APP"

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
