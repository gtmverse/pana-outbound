"""Workspace deletion eligibility and execution."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.events.models import Event
from apps.leads.models import Lead
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)

ACTIVE_SUBSCRIPTION_STATUSES = frozenset({'active', 'trialing', 'in_trial', 'past_due', 'paused'})
DELETION_GRACE_DAYS = 30


def _member_emails(workspace) -> list[str]:
    emails: list[str] = []
    seen: set[str] = set()
    memberships = WorkspaceMembership.objects.filter(
        workspace=workspace,
        is_active=True,
    ).select_related('user')

    for membership in memberships:
        email = None
        if membership.user and membership.user.email:
            email = membership.user.email.strip().lower()
        elif membership.invited_email:
            email = membership.invited_email.strip().lower()
        if email and email not in seen:
            seen.add(email)
            emails.append(email)
    return emails


def workspace_deletion_summary(workspace: Workspace) -> dict:
    """Counts shown before a destructive delete (owner or platform admin)."""
    member_count = WorkspaceMembership.objects.filter(
        workspace=workspace,
        is_active=True,
        invite_token__isnull=True,
        user__isnull=False,
    ).count()
    pending_invites = WorkspaceMembership.objects.filter(
        workspace=workspace,
        invite_token__isnull=False,
    ).count()
    return {
        'member_count': member_count,
        'pending_invite_count': pending_invites,
        'event_count': Event.objects.filter(workspace=workspace).count(),
        'lead_count': Lead.objects.filter(workspace=workspace).count(),
        'subscription_status': (workspace.subscription_status or '').strip(),
        'already_scheduled': workspace.deletion_scheduled_at is not None,
        'scheduled_for': (
            workspace.deletion_scheduled_at.isoformat()
            if workspace.deletion_scheduled_at
            else None
        ),
    }


def build_workspace_deletion_eligibility(workspace: Workspace, *, user) -> dict:
    """Return eligibility payload for workspace deletion."""
    blockers: list[dict] = []

    if workspace.deletion_scheduled_at:
        blockers.append({
            'type': 'already_scheduled',
            'message': (
                f'This workspace is already scheduled for deletion on '
                f'{workspace.deletion_scheduled_at.strftime("%B %d, %Y")}. '
                'Contact support to cancel.'
            ),
            'scheduled_for': workspace.deletion_scheduled_at.isoformat(),
        })

    if workspace.owner_id != user.id:
        blockers.append({
            'type': 'not_owner',
            'message': 'Only the workspace owner can delete this workspace.',
        })

    sub_status = (workspace.subscription_status or '').strip().lower()
    if workspace.stripe_subscription_id and sub_status in ACTIVE_SUBSCRIPTION_STATUSES:
        blockers.append({
            'type': 'active_subscription',
            'message': 'Cancel your subscription before deleting the workspace.',
            'action': 'manage_billing',
            'action_url': f'/events/{workspace.id}/settings/billing',
        })

    summary = workspace_deletion_summary(workspace)

    return {
        'eligible': len(blockers) == 0,
        'blockers': blockers,
        'warnings': [
            'All events, leads, expenses, forms, and landing pages will be permanently deleted after the grace period.',
            'All team members will lose access to this workspace immediately.',
            'An active subscription will be cancelled if one exists.',
        ],
        'summary': {
            'member_count': summary['member_count'],
            'pending_invite_count': summary['pending_invite_count'],
            'event_count': summary['event_count'],
            'lead_count': summary['lead_count'],
        },
        'already_scheduled': summary['already_scheduled'],
        'scheduled_for': summary['scheduled_for'],
    }


def _cancel_stripe(workspace: Workspace) -> bool:
    """Cancel Stripe subscription. Returns True on success, False on failure."""
    try:
        from apps.billing.services.stripe_service import cancel_workspace_subscription
        cancel_workspace_subscription(workspace)
        return True
    except Exception:
        logger.exception(
            'Failed to cancel Stripe subscription for workspace %s',
            workspace.id,
        )
        return False


def _delete_workspace_s3_assets(workspace: Workspace) -> None:
    try:
        from apps.users.models import BusinessCard
        from apps.users.services.business_card_image_service import business_card_image_service

        for card in BusinessCard.objects.filter(workspace=workspace):
            try:
                business_card_image_service.delete_all_card_images(
                    str(card.id),
                    str(workspace.id),
                    image_url=card.image_url,
                )
            except Exception:
                logger.exception('Failed to delete business card images for card %s', card.id)
    except Exception:
        logger.exception('Failed S3 cleanup for workspace %s', workspace.id)


def _remaining_workspace_ids_for_user(user, *, exclude_workspace_id) -> list[str]:
    qs = WorkspaceMembership.objects.filter(
        user=user,
        is_active=True,
        invite_token__isnull=True,
    ).exclude(workspace_id=exclude_workspace_id).values_list('workspace_id', flat=True)
    scheduled_ids = set(
        Workspace.objects.filter(
            id__in=qs,
            deletion_scheduled_at__isnull=False,
        ).values_list('id', flat=True)
    )
    return [
        str(ws_id) for ws_id in qs
        if ws_id not in scheduled_ids
    ]


def schedule_workspace_deletion(*, workspace: Workspace, requested_by) -> dict:
    """Schedule workspace for permanent deletion after the grace period."""
    if workspace.owner_id != requested_by.id:
        raise PermissionError('Only the workspace owner can delete this workspace.')

    if workspace.deletion_scheduled_at:
        raise ValueError('Workspace is already scheduled for deletion.')

    cancel_token = secrets.token_urlsafe(32)
    scheduled_at = timezone.now() + timedelta(days=DELETION_GRACE_DAYS)
    workspace_name = workspace.name
    workspace_id = workspace.id
    member_emails = _member_emails(workspace)
    deleted_by_name = (requested_by.name or '').strip() or requested_by.email
    owner_email = (requested_by.email or '').strip()

    workspace.deletion_scheduled_at = scheduled_at
    workspace.deletion_cancel_token = cancel_token
    workspace.save(update_fields=[
        'deletion_scheduled_at',
        'deletion_cancel_token',
        'updated_at',
    ])

    stripe_cancel_failed = not _cancel_stripe(workspace)

    from apps.integrations.models import Connection, ConnectionStatus

    Connection.objects.filter(
        workspace=workspace,
        provider_key='google-calendar',
    ).update(status=ConnectionStatus.DISCONNECTED)

    from apps.users.models import AuthAudit

    AuthAudit.objects.create(
        user=requested_by,
        event_type='workspace_deletion_scheduled',
        meta={
            'workspace_id': str(workspace_id),
            'scheduled_for': scheduled_at.isoformat(),
            'stripe_cancel_failed': stripe_cancel_failed,
        },
    )

    from apps.workspaces.services.workspace_deletion_email import (
        notify_workspace_deletion_scheduled,
    )

    notify_workspace_deletion_scheduled(
        workspace_name=workspace_name,
        member_emails=member_emails,
        deleted_by_name=deleted_by_name,
        deleted_by_email=requested_by.email,
        scheduled_for=scheduled_at,
        owner_email=owner_email,
        cancel_token=cancel_token,
    )

    remaining = _remaining_workspace_ids_for_user(
        requested_by,
        exclude_workspace_id=workspace_id,
    )

    return {
        'scheduled': True,
        'deletion_date': scheduled_at.isoformat(),
        'remaining_workspace_ids': remaining,
        'message': (
            f'Workspace deletion scheduled. Your workspace will be permanently deleted '
            f'on {scheduled_at.strftime("%B %d, %Y")}.'
        ),
    }


def _execute_workspace_delete(
    *,
    workspace: Workspace,
    requested_by,
    audit_event_type: str,
    audit_meta: dict | None = None,
) -> dict:
    """Shared permanent delete path used by owner and platform-admin flows."""
    workspace_name = workspace.name
    workspace_id = workspace.id
    member_emails = _member_emails(workspace)
    deleted_by_name = (requested_by.name or '').strip() or requested_by.email
    meta = {
        'workspace_id': str(workspace_id),
        'workspace_name': workspace_name,
        **(audit_meta or {}),
    }

    with transaction.atomic():
        _cancel_stripe(workspace)
        _delete_workspace_s3_assets(workspace)

        from apps.integrations.models import Connection, ConnectionStatus

        Connection.objects.filter(
            workspace=workspace,
            provider_key='google-calendar',
        ).update(status=ConnectionStatus.DISCONNECTED)

        from apps.users.models import AuthAudit

        AuthAudit.objects.create(
            user=requested_by,
            event_type=audit_event_type,
            meta=meta,
        )

        workspace.delete()

    from apps.workspaces.services.workspace_deletion_email import (
        notify_workspace_deleted,
    )

    notify_workspace_deleted(
        workspace_name=workspace_name,
        member_emails=member_emails,
        deleted_by_name=deleted_by_name,
        deleted_by_email=requested_by.email,
        exclude_email=(requested_by.email or '').strip().lower(),
    )

    remaining = _remaining_workspace_ids_for_user(
        requested_by,
        exclude_workspace_id=workspace_id,
    )

    return {
        'message': 'Workspace deleted successfully.',
        'workspace_name': workspace_name,
        'workspace_id': str(workspace_id),
        'remaining_workspace_ids': remaining,
    }


def delete_workspace(*, workspace: Workspace, requested_by) -> dict:
    """Permanently delete a workspace and notify members."""
    if workspace.owner_id != requested_by.id:
        raise PermissionError('Only the workspace owner can delete this workspace.')

    return _execute_workspace_delete(
        workspace=workspace,
        requested_by=requested_by,
        audit_event_type='workspace_deleted',
    )


#: Typed into the second confirmation step for platform-admin deletes.
PLATFORM_WORKSPACE_DELETE_CONFIRM = 'DELETE_WORKSPACE'


def delete_workspace_as_platform_admin(
    *,
    workspace: Workspace,
    requested_by,
    confirmation_name: str,
    confirm: str,
) -> dict:
    """Permanently delete any workspace from the platform admin portal.

    Requires the workspace name and the fixed confirm phrase so a single
    accidental click cannot wipe a customer workspace.
    """
    expected_name = (workspace.name or '').strip()
    if (confirmation_name or '').strip() != expected_name:
        raise ValueError('Confirmation must match the workspace name exactly.')
    if (confirm or '').strip() != PLATFORM_WORKSPACE_DELETE_CONFIRM:
        raise ValueError(
            f'Confirmation phrase must be {PLATFORM_WORKSPACE_DELETE_CONFIRM}.'
        )

    return _execute_workspace_delete(
        workspace=workspace,
        requested_by=requested_by,
        audit_event_type='platform_workspace_deleted',
        audit_meta={'via': 'platform_admin'},
    )
