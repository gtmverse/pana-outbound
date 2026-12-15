"""Normalize lead follow-up fields."""

from __future__ import annotations

from datetime import timezone as dt_timezone
from typing import Any

from apps.leads.follow_up_choices import (
    DETAILED_NEXT_ACTION_MAX_LENGTH,
    FOLLOW_UP_REMINDER_VALUES,
    NEXT_ACTION_VALUES,
)


def normalize_next_action(value: Any) -> str:
    slug = str(value or "").strip()
    return slug if slug in NEXT_ACTION_VALUES else ""


def normalize_follow_up_reminder(value: Any) -> str:
    slug = str(value or "").strip()
    return slug if slug in FOLLOW_UP_REMINDER_VALUES else ""


def normalize_detailed_next_action(value: Any) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    return text[:DETAILED_NEXT_ACTION_MAX_LENGTH]


def build_individual_follow_up_notes(lead) -> str:
    """Return only the lead notes for IndividualFollowUp."""
    return (getattr(lead, "notes", "") or "").strip()


def sync_individual_follow_up_for_lead(lead, *, user=None):
    """Automatically create or update the IndividualFollowUp record linked to this lead."""
    from datetime import timedelta
    from django.utils import timezone
    from apps.users.models import IndividualFollowUp

    has_follow_up = bool(
        lead.next_follow_up_date
        or getattr(lead, "next_action", None)
        or (getattr(lead, "detailed_next_action", "") or "").strip()
    )
    if not has_follow_up:
        return None

    when = lead.next_follow_up_date
    if when is None:
        when = timezone.now() + timedelta(days=1)
        lead.next_follow_up_date = when
        lead.save(update_fields=["next_follow_up_date"])

    if timezone.is_naive(when):
        when = timezone.make_aware(when, dt_timezone.utc)

    workspace = getattr(lead, "workspace", None)
    if not workspace and getattr(lead, "workspace_id", None):
        from apps.workspaces.models import Workspace

        workspace = Workspace.objects.filter(pk=lead.workspace_id).first()

    if not workspace:
        return None

    notes = build_individual_follow_up_notes(lead)

    owners = []
    if user and getattr(user, "is_authenticated", False):
        owners.append(user)
    if lead.assigned_to and lead.assigned_to not in owners:
        owners.append(lead.assigned_to)

    if not owners:
        ws_owner = getattr(workspace, "owner", None)
        if ws_owner:
            owners.append(ws_owner)

    if not owners:
        return None

    created_follow_up = None
    for owner in owners:
        follow_up, _ = IndividualFollowUp.objects.update_or_create(
            workspace=workspace,
            owner=owner,
            contact=lead,
            defaults={
                "next_follow_up_at": when,
                "status": IndividualFollowUp.STATUS_TODO,
                "notes": notes,
                "completed_at": None,
            },
        )
        if created_follow_up is None:
            created_follow_up = follow_up

    return created_follow_up
