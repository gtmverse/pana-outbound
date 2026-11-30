"""Resolve lead assignee ids for workspace members."""

from __future__ import annotations

from typing import Any

from django.contrib.auth import get_user_model

from apps.workspaces.models import WorkspaceMembership

User = get_user_model()

ASSIGNEE_VALIDATION_MESSAGE = (
    "Invalid assignee for this workspace. Use the member's user id "
    '(the "user" field from GET /workspaces/{id}/members/), not the membership id.'
)


def active_workspace_member_queryset(workspace_id):
    return WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        is_active=True,
        invite_token__isnull=True,
        user_id__isnull=False,
    )


def resolve_workspace_assignee_user_id(workspace_id, raw_id: Any) -> str | None:
    """
    Accept either a workspace member's user id or membership id.

    Mobile clients historically sent membership ``id``; web uses ``user``.
    Returns the user id string when valid, else None.
    """
    if not workspace_id or raw_id in (None, ""):
        return None

    raw = str(raw_id).strip()
    if not raw:
        return None

    members = active_workspace_member_queryset(workspace_id)
    user_ids = {str(uid) for uid in members.values_list("user_id", flat=True)}
    if raw in user_ids:
        return raw

    membership = members.filter(id=raw).only("user_id").first()
    if membership and membership.user_id:
        return str(membership.user_id)

    return None
