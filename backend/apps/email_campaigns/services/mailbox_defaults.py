"""Helpers for resolving and managing workspace default mailboxes."""

from __future__ import annotations

from django.db import transaction

from apps.email_campaigns.models import MailboxConnection, MailboxConnectionStatus


def get_default_mailbox(workspace_id) -> MailboxConnection | None:
    """Return the workspace default connected mailbox, if any."""
    return (
        MailboxConnection.objects.filter(
            workspace_id=workspace_id,
            is_default=True,
            status=MailboxConnectionStatus.CONNECTED,
        )
        .order_by('-updated_at')
        .first()
    )


def get_usable_mailbox(workspace_id) -> MailboxConnection | None:
    """Prefer default connected mailbox; otherwise any connected mailbox."""
    default = get_default_mailbox(workspace_id)
    if default:
        return default
    return (
        MailboxConnection.objects.filter(
            workspace_id=workspace_id,
            status=MailboxConnectionStatus.CONNECTED,
        )
        .order_by('-is_default', '-updated_at')
        .first()
    )


@transaction.atomic
def set_default_mailbox(connection: MailboxConnection) -> MailboxConnection:
    MailboxConnection.objects.filter(
        workspace_id=connection.workspace_id,
        is_default=True,
    ).exclude(pk=connection.pk).update(is_default=False)
    if not connection.is_default:
        connection.is_default = True
        connection.save(update_fields=['is_default', 'updated_at'])
    return connection


@transaction.atomic
def ensure_workspace_has_default(workspace_id) -> MailboxConnection | None:
    """If no default exists, promote the most recently connected mailbox."""
    existing = get_default_mailbox(workspace_id)
    if existing:
        return existing
    candidate = (
        MailboxConnection.objects.filter(
            workspace_id=workspace_id,
            status=MailboxConnectionStatus.CONNECTED,
        )
        .order_by('-updated_at')
        .first()
    )
    if candidate:
        return set_default_mailbox(candidate)
    return None
