"""Resolve the frontend origin to use for user-facing links.

There is one app: APP_DOMAIN / FRONTEND_URL.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings


def _strip(url: str | None) -> str:
    return (url or "").strip().rstrip("/")


def app_frontend_origin() -> str:
    return _strip(
        getattr(settings, "FRONTEND_URL", None)
        or getattr(settings, "APP_DOMAIN", None)
        or "http://localhost:3000"
    )


def origin_for_workspace(workspace) -> str:
    return app_frontend_origin()


def origin_for_user(user, *, workspace=None) -> str:
    return app_frontend_origin()


def allowlisted_frontend_origins() -> list[str]:
    """Origins a client may ask to be sent back to after checkout."""
    seen: set[str] = set()
    out: list[str] = []
    for raw in (
        app_frontend_origin(),
        _strip(getattr(settings, "APP_DOMAIN", None)),
    ):
        if raw and raw not in seen:
            seen.add(raw)
            out.append(raw)
    return out


def is_allowlisted_return_origin(origin: Any) -> bool:
    """True when a client-supplied return origin matches a known frontend."""
    candidate = _strip(str(origin or ""))
    if not candidate:
        return False
    allowed = {o.lower() for o in allowlisted_frontend_origins()}
    return candidate.lower() in allowed
