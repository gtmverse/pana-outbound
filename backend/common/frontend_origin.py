"""Resolve which product frontend origin to use for user-facing links.

Team product: events.pana.space (APP_DOMAIN / FRONTEND_URL)
Individual / Olai: olai.pana.space (INDIVIDUAL_FRONTEND_URL)
"""

from __future__ import annotations

from typing import Any

from django.conf import settings

from apps.users.services.plan_segment import (
    PLAN_SEGMENT_INDIVIDUAL,
    get_plan_segment_from_metadata,
    normalize_plan_segment,
)


def _strip(url: str | None) -> str:
    return (url or "").strip().rstrip("/")


def team_frontend_origin() -> str:
    return _strip(
        getattr(settings, "FRONTEND_URL", None)
        or getattr(settings, "APP_DOMAIN", None)
        or "http://localhost:3000"
    )


def individual_frontend_origin() -> str:
    """Olai / solo app origin. Falls back to team origin when unset (local/dev)."""
    dedicated = _strip(getattr(settings, "INDIVIDUAL_FRONTEND_URL", None))
    if dedicated:
        return dedicated
    return team_frontend_origin()


def origin_for_plan_segment(segment: str | None) -> str:
    if normalize_plan_segment(segment) == PLAN_SEGMENT_INDIVIDUAL:
        return individual_frontend_origin()
    return team_frontend_origin()


def origin_for_workspace(workspace) -> str:
    from apps.billing.services.subscription_access import workspace_plan_segment

    return origin_for_plan_segment(workspace_plan_segment(workspace))


def origin_for_user(user, *, workspace=None) -> str:
    """Prefer explicit user metadata, then workspace segment, else team."""
    if workspace is not None:
        return origin_for_workspace(workspace)
    user_seg = get_plan_segment_from_metadata(getattr(user, "metadata", None))
    if user_seg:
        return origin_for_plan_segment(user_seg)
    return team_frontend_origin()


def allowlisted_frontend_origins() -> list[str]:
    """Origins browsers may call the API from (team + individual + local)."""
    seen: set[str] = set()
    out: list[str] = []
    for raw in (
        team_frontend_origin(),
        individual_frontend_origin(),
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
