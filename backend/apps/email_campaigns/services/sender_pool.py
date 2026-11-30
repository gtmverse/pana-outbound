"""Weighted mailbox selection for sequence / campaign sends."""

from __future__ import annotations

import random
from typing import Any
from uuid import UUID

from apps.email_campaigns.models import (
    EmailCampaign,
    EmailSequence,
    MailboxConnection,
    MailboxConnectionStatus,
)
from apps.email_campaigns.services.mailbox_send import check_send_limit


def normalize_sender_pool(raw: Any) -> list[dict]:
    """Return cleaned [{mailbox_id: str, weight: int}, ...] entries."""
    if not isinstance(raw, list):
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        mailbox_id = str(item.get('mailbox_id') or item.get('id') or '').strip()
        if not mailbox_id or mailbox_id in seen:
            continue
        try:
            UUID(mailbox_id)
        except (TypeError, ValueError):
            continue
        try:
            weight = int(item.get('weight', 1))
        except (TypeError, ValueError):
            weight = 1
        if weight < 1:
            weight = 1
        if weight > 1000:
            weight = 1000
        seen.add(mailbox_id)
        out.append({'mailbox_id': mailbox_id, 'weight': weight})
    return out


def validate_sender_pool_for_workspace(
    workspace_id,
    raw: Any,
) -> list[dict]:
    """Validate pool entries belong to the workspace; raise ValueError on bad input."""
    pool = normalize_sender_pool(raw)
    if not pool:
        return []
    ids = [entry['mailbox_id'] for entry in pool]
    found = {
        str(pk): True
        for pk in MailboxConnection.objects.filter(
            workspace_id=workspace_id,
            id__in=ids,
        )
        .exclude(status=MailboxConnectionStatus.DISCONNECTED)
        .values_list('id', flat=True)
    }
    missing = [mid for mid in ids if mid not in found]
    if missing:
        raise ValueError(f'Unknown or disconnected mailbox(es): {", ".join(missing)}')
    return pool


def has_senders(*, sender_pool=None, sender_connection_id=None) -> bool:
    return bool(normalize_sender_pool(sender_pool)) or bool(sender_connection_id)


def sequence_has_senders(sequence: EmailSequence) -> bool:
    return has_senders(
        sender_pool=sequence.sender_pool,
        sender_connection_id=sequence.sender_connection_id,
    )


def sender_pool_mailbox_ids(
    *,
    sender_pool=None,
    sender_connection_id=None,
) -> list[str]:
    pool = normalize_sender_pool(sender_pool)
    if not pool and sender_connection_id:
        pool = [{'mailbox_id': str(sender_connection_id), 'weight': 1}]
    return [entry['mailbox_id'] for entry in pool]


def validate_sender_pool_healthy(
    workspace_id,
    *,
    sender_pool=None,
    sender_connection_id=None,
) -> None:
    """Raise ValueError when the pool is empty or any mailbox is not connected."""
    ids = sender_pool_mailbox_ids(
        sender_pool=sender_pool,
        sender_connection_id=sender_connection_id,
    )
    if not ids:
        raise ValueError('Configure at least one sender mailbox with weight')

    connected = {
        str(pk)
        for pk in MailboxConnection.objects.filter(
            workspace_id=workspace_id,
            id__in=ids,
            status=MailboxConnectionStatus.CONNECTED,
        ).values_list('id', flat=True)
    }
    unhealthy = [mid for mid in ids if mid not in connected]
    if unhealthy:
        raise ValueError(
            'One or more sender mailboxes need reconnect before activating. '
            'Open Mailbox config → Manage and use Reconnect or Send test.'
        )


def sequence_has_healthy_senders(sequence: EmailSequence) -> bool:
    try:
        validate_sender_pool_healthy(
            sequence.workspace_id,
            sender_pool=sequence.sender_pool,
            sender_connection_id=sequence.sender_connection_id,
        )
        return True
    except ValueError:
        return False


def campaign_has_senders(campaign: EmailCampaign) -> bool:
    return has_senders(
        sender_pool=campaign.sender_pool,
        sender_connection_id=campaign.sender_connection_id,
    )


def primary_mailbox_id_from_pool(pool: list[dict]) -> str | None:
    if not pool:
        return None
    return max(pool, key=lambda e: e['weight'])['mailbox_id']


def sync_primary_sender_fields(instance, pool) -> None:
    """Normalize pool and sync sender_connection to the highest-weight mailbox."""
    normalized = normalize_sender_pool(
        pool if pool is not None else getattr(instance, 'sender_pool', None)
    )
    primary_id = primary_mailbox_id_from_pool(normalized)
    update_fields = []
    if instance.sender_pool != normalized:
        instance.sender_pool = normalized
        update_fields.append('sender_pool')
    if primary_id:
        if str(instance.sender_connection_id or '') != primary_id:
            instance.sender_connection_id = primary_id
            update_fields.append('sender_connection')
    elif instance.sender_connection_id is not None:
        instance.sender_connection_id = None
        update_fields.append('sender_connection')
    if update_fields:
        update_fields.append('updated_at')
        instance.save(update_fields=update_fields)


def resolve_weighted_sender(
    *,
    workspace_id,
    sender_pool=None,
    sender_connection_id=None,
    sender_connection=None,
    allow_over_limit_fallback: bool = True,
) -> MailboxConnection | None:
    """
    Pick a connected mailbox from the weighted pool that is under its daily limit.
    Falls back to sender_connection when the pool is empty.
    When allow_over_limit_fallback is False, returns None if every mailbox is at limit.
    """
    pool = normalize_sender_pool(sender_pool)
    fallback_id = sender_connection_id or (
        str(sender_connection.id) if sender_connection is not None else None
    )
    if not pool and fallback_id:
        pool = [{'mailbox_id': str(fallback_id), 'weight': 1}]
    if not pool:
        return None

    ids = [e['mailbox_id'] for e in pool]
    weight_by_id = {e['mailbox_id']: e['weight'] for e in pool}
    mailboxes = {
        str(m.id): m
        for m in MailboxConnection.objects.filter(
            workspace_id=workspace_id,
            id__in=ids,
            status=MailboxConnectionStatus.CONNECTED,
        )
    }

    eligible: list[tuple[MailboxConnection, int]] = []
    for mid, weight in weight_by_id.items():
        connection = mailboxes.get(mid)
        if not connection:
            continue
        if check_send_limit(connection):
            continue
        eligible.append((connection, weight))

    if not eligible:
        if not allow_over_limit_fallback:
            return None
        for mid in ids:
            connection = mailboxes.get(mid)
            if connection:
                return connection
        if sender_connection is not None:
            return sender_connection
        if fallback_id and fallback_id in mailboxes:
            return mailboxes[fallback_id]
        return None

    total = sum(w for _, w in eligible)
    pick = random.uniform(0, total)
    cursor = 0.0
    for connection, weight in eligible:
        cursor += weight
        if pick <= cursor:
            return connection
    return eligible[-1][0]


def resolve_sequence_sender(sequence: EmailSequence) -> MailboxConnection | None:
    return resolve_weighted_sender(
        workspace_id=sequence.workspace_id,
        sender_pool=sequence.sender_pool,
        sender_connection_id=sequence.sender_connection_id,
        sender_connection=sequence.sender_connection,
        allow_over_limit_fallback=False,
    )


def resolve_enrollment_sender(
    sequence: EmailSequence,
    enrollment,
) -> MailboxConnection | None:
    """
    Prefer the mailbox that already sent earlier steps for this enrollment.

    Sticky identity keeps From-address / threading consistent. If that mailbox is
    at its daily limit we still return it so the send path can defer (instead of
    silently switching senders). Fall back to the sequence pool only when there
    is no sticky mailbox or it is disconnected / not usable.
    """
    sticky_id = getattr(enrollment, 'sender_connection_id', None)
    sticky = None
    if sticky_id:
        sticky = (
            MailboxConnection.objects.filter(
                id=sticky_id,
                workspace_id=sequence.workspace_id,
            )
            .exclude(status=MailboxConnectionStatus.DISCONNECTED)
            .first()
        )

    if sticky and sticky.status in (
        MailboxConnectionStatus.CONNECTED,
        MailboxConnectionStatus.ERROR,
    ):
        pool = normalize_sender_pool(sequence.sender_pool)
        pool_ids = {e['mailbox_id'] for e in pool}
        if not pool_ids:
            if sequence.sender_connection_id:
                pool_ids.add(str(sequence.sender_connection_id))
        # Allow sticky even if pool was edited, as long as it still belongs
        # to the workspace (already filtered). Prefer pool membership when set.
        if not pool_ids or str(sticky.id) in pool_ids:
            return sticky
        # Sticky no longer in pool — fall through to pool pick.

    return resolve_sequence_sender(sequence)


def resolve_campaign_sender(campaign: EmailCampaign) -> MailboxConnection | None:
    return resolve_weighted_sender(
        workspace_id=campaign.workspace_id,
        sender_pool=campaign.sender_pool,
        sender_connection_id=campaign.sender_connection_id,
        sender_connection=campaign.sender_connection,
    )
