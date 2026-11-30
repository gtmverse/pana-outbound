"""Provision customer workspaces from the platform admin portal."""

from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction
from django.utils import timezone

from apps.billing.models import WorkspacePlanOverride
from apps.users.models import User
from apps.users.services.plan_segment import (
    METADATA_KEY as PLAN_SEGMENT_METADATA_KEY,
    PLAN_SEGMENT_TEAM,
    normalize_plan_segment,
)
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.services.workspace_invite import invite_email_to_workspace

PROVISIONED_OWNER_EMAIL_KEY = "provisioned_owner_email"
PROVISIONED_BY_USER_ID_KEY = "provisioned_by_user_id"

# Events (team) customer workspaces start on a Professional trial so the invited
# customer has a seat; the free tier only allows one member.
PROVISIONED_TRIAL_PLAN_TIER = "team_professional"
PROVISIONED_TRIAL_DAYS = 14


def _normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def is_platform_provisioned_workspace(workspace: Workspace) -> bool:
    """True when the workspace was created via platform customer provisioning."""
    metadata = workspace.metadata or {}
    return bool(metadata.get(PROVISIONED_BY_USER_ID_KEY))


def mark_provisioned_owner_email(workspace: Workspace, email: str) -> bool:
    """
    Record the intended customer owner on an ownerless provisioned workspace.

    Used when onboarding invites the customer later from Team settings.
    """
    if workspace.owner_id:
        return False
    if not is_platform_provisioned_workspace(workspace):
        return False

    normalized = _normalize_email(email)
    if not normalized:
        return False

    metadata = dict(workspace.metadata or {})
    metadata[PROVISIONED_OWNER_EMAIL_KEY] = normalized
    workspace.metadata = metadata
    workspace.save(update_fields=["metadata", "updated_at"])
    return True


def apply_provisioned_owner_on_accept(workspace: Workspace, user: User) -> bool:
    """
    When a platform-provisioned workspace has no owner yet, assign ownership
    to the invited customer when they accept their invite.
    """
    if workspace.owner_id:
        return False

    metadata = dict(workspace.metadata or {})
    expected = _normalize_email(metadata.get(PROVISIONED_OWNER_EMAIL_KEY) or "")
    if not expected:
        return False
    if _normalize_email(user.email) != expected:
        return False

    workspace.owner = user
    workspace.save(update_fields=["owner", "updated_at"])
    return True


def _start_team_trial(workspace: Workspace, platform_admin_user: User) -> None:
    metadata = dict(workspace.metadata or {})
    metadata[PLAN_SEGMENT_METADATA_KEY] = PLAN_SEGMENT_TEAM
    workspace.metadata = metadata
    workspace.plan_segment = PLAN_SEGMENT_TEAM
    workspace.save(update_fields=["metadata", "plan_segment", "updated_at"])

    WorkspacePlanOverride.objects.update_or_create(
        workspace=workspace,
        defaults={
            "enabled": True,
            "effective_plan_tier": PROVISIONED_TRIAL_PLAN_TIER,
            "expires_at": timezone.now() + timedelta(days=PROVISIONED_TRIAL_DAYS),
            "notes": f"{PROVISIONED_TRIAL_DAYS}-day Professional trial (platform provisioned)",
            "updated_by": platform_admin_user,
        },
    )


def provision_workspace_for_customer(
    *,
    platform_admin_user: User,
    workspace_name: str,
    owner_email: str | None = None,
    plan_segment: str | None = None,
) -> dict:
    """
    Create a workspace for a customer and add the platform admin as admin.

    When owner_email is provided, invite the customer immediately (they become
    owner on invite accept). When omitted, the onboarding manager can set up
    the workspace first and invite from Team settings later.

    plan_segment="team" (Events) marks the workspace as team and grants a
    14-day Professional trial via a plan override before any invite is sent.
    """
    workspace_name = (workspace_name or "").strip()
    owner_email = _normalize_email(owner_email or "")
    if not workspace_name:
        raise ValueError("Workspace name is required.")

    if owner_email:
        admin_email = _normalize_email(platform_admin_user.email)
        if owner_email == admin_email:
            raise ValueError("Customer email must differ from your account email.")
        try:
            validate_email(owner_email)
        except ValidationError as exc:
            raise ValueError("Enter a valid customer email.") from exc

        if not getattr(settings, "RESEND_API_KEY", None):
            raise ValueError(
                "Email is not configured (RESEND_API_KEY). Set the key to send invitations."
            )

    metadata = {
        PROVISIONED_BY_USER_ID_KEY: str(platform_admin_user.id),
    }
    if owner_email:
        metadata[PROVISIONED_OWNER_EMAIL_KEY] = owner_email

    invite_result = None
    with transaction.atomic():
        workspace = Workspace.objects.create(
            name=workspace_name,
            owner=None,
            metadata=metadata,
        )

        if normalize_plan_segment(plan_segment) == PLAN_SEGMENT_TEAM:
            _start_team_trial(workspace, platform_admin_user)

        WorkspaceMembership.objects.create(
            workspace=workspace,
            user=platform_admin_user,
            role="admin",
            is_active=True,
            joined_at=timezone.now(),
            invited_by=platform_admin_user,
        )

        if owner_email:
            invite_result = invite_email_to_workspace(
                workspace,
                platform_admin_user,
                owner_email,
                role="admin",
            )

    if owner_email and not invite_result.get("ok"):
        raise ValueError(
            invite_result.get("error") or "Failed to invite the customer."
        )

    return {
        "workspace_id": str(workspace.id),
        "workspace_name": workspace.name,
        "owner_email": owner_email or None,
        "invite_sent": bool(owner_email),
        "invite": invite_result,
    }
