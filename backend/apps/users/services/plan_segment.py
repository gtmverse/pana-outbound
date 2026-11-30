"""Workspace / user plan segment for individual vs team product surfaces."""

from __future__ import annotations

from typing import Any

PLAN_SEGMENT_INDIVIDUAL = "individual"
PLAN_SEGMENT_TEAM = "team"
VALID_PLAN_SEGMENTS = frozenset({PLAN_SEGMENT_INDIVIDUAL, PLAN_SEGMENT_TEAM})

METADATA_KEY = "plan_segment"


def normalize_plan_segment(value: Any) -> str | None:
    if value is None:
        return None
    raw = str(value).strip().lower()
    if raw in VALID_PLAN_SEGMENTS:
        return raw
    return None


def resolve_plan_segment_from_signup(
    *,
    plan: Any = None,
    plan_segment: Any = None,
    sales_allow: bool = False,
) -> str:
    """
    Signup URL rules:
    - sales_allow / allow=1 → team
    - plan=team or plan_segment=team → team
    - otherwise → individual
    """
    if sales_allow:
        return PLAN_SEGMENT_TEAM
    explicit = normalize_plan_segment(plan_segment) or normalize_plan_segment(plan)
    if explicit == PLAN_SEGMENT_TEAM:
        return PLAN_SEGMENT_TEAM
    return PLAN_SEGMENT_INDIVIDUAL


def get_plan_segment_from_metadata(metadata: dict | None) -> str | None:
    if not isinstance(metadata, dict):
        return None
    return normalize_plan_segment(metadata.get(METADATA_KEY))


def apply_plan_segment(user, segment: str, *, workspace=None) -> str:
    """Persist plan_segment on user metadata and workspace (column + metadata)."""
    resolved = normalize_plan_segment(segment) or PLAN_SEGMENT_INDIVIDUAL
    user_md = dict(user.metadata or {})
    if user_md.get(METADATA_KEY) != resolved:
        user_md[METADATA_KEY] = resolved
        user.metadata = user_md
        user.save(update_fields=["metadata", "updated_at"])

    if workspace is not None:
        ws_update_fields: list[str] = []
        ws_md = dict(workspace.metadata or {})
        if ws_md.get(METADATA_KEY) != resolved:
            ws_md[METADATA_KEY] = resolved
            workspace.metadata = ws_md
            ws_update_fields.append("metadata")
        if getattr(workspace, "plan_segment", None) != resolved:
            workspace.plan_segment = resolved
            ws_update_fields.append("plan_segment")
        if ws_update_fields:
            if "updated_at" not in ws_update_fields:
                ws_update_fields.append("updated_at")
            workspace.save(update_fields=ws_update_fields)

    return resolved


def ensure_plan_segment(user, segment: str | None, *, workspace=None, force: bool = False) -> str:
    """
    Set plan_segment when missing, or when force=True (e.g. incomplete onboarding sync).
    Returns the effective segment.
    """
    existing = get_plan_segment_from_metadata(user.metadata)
    if existing and not force:
        if workspace is not None:
            apply_plan_segment(user, existing, workspace=workspace)
        return existing
    return apply_plan_segment(
        user,
        segment or PLAN_SEGMENT_INDIVIDUAL,
        workspace=workspace,
    )
