"""Sequence campaign clone / lifecycle helpers."""

from __future__ import annotations

from django.db import transaction

from apps.email_campaigns.models import (
    EmailSequence,
    SequenceStatus,
    SequenceStep,
)

# Fields that change send pacing / mailbox selection. Editing these while the
# campaign is ACTIVE is blocked — Pause → edit → Activate (rebalance on activate).
CAPACITY_EDIT_FIELDS = frozenset(
    {
        'sender_pool',
        'sender_connection',
        'send_window_start',
        'send_window_end',
        'send_weekdays',
        'timezone',
    }
)

PAUSE_BEFORE_CAPACITY_EDIT_MESSAGE = (
    'Pause this campaign before changing senders or send schedule. '
    'Activate again to apply the new pace.'
)


def capacity_schedule_signature(sequence: EmailSequence) -> tuple:
    """
    Snapshot of fields that affect how active enrollments are paced.

    Used to decide whether a PATCH should rebalance an active sequence's
    ``next_send_at`` queue. Sticky From-address is unchanged by rebalance.
    """
    from apps.email_campaigns.services.sender_pool import normalize_sender_pool

    pool = normalize_sender_pool(sequence.sender_pool)
    pool_key = tuple((e['mailbox_id'], int(e['weight'])) for e in pool)
    weekdays = tuple(sorted(int(d) for d in (sequence.send_weekdays or []) if d is not None))
    return (
        pool_key,
        str(sequence.send_window_start or ''),
        str(sequence.send_window_end or ''),
        weekdays,
        (sequence.timezone or 'UTC').strip() or 'UTC',
        str(sequence.sender_connection_id or ''),
    )


def active_sequences_using_mailbox(*, workspace_id, mailbox_id) -> list[EmailSequence]:
    """ACTIVE sequences whose sender pool (or primary) includes this mailbox."""
    mid = str(mailbox_id)
    from apps.email_campaigns.services.sender_pool import sender_pool_mailbox_ids

    out: list[EmailSequence] = []
    qs = EmailSequence.objects.filter(
        workspace_id=workspace_id,
        status=SequenceStatus.ACTIVE,
    )
    for sequence in qs.iterator():
        ids = sender_pool_mailbox_ids(
            sender_pool=sequence.sender_pool,
            sender_connection_id=sequence.sender_connection_id,
        )
        if mid in ids:
            out.append(sequence)
    return out


def rebalance_active_sequence_after_capacity_change(
    sequence: EmailSequence,
    *,
    previous_signature: tuple | None,
) -> int:
    """
    Re-pace active enrollments when pool/window/weekdays/timezone changed.

    Only runs for ACTIVE sequences. Returns number of enrollments updated.
    Sticky mailbox per enrollment is preserved (rebalance only touches schedule).

    Prefer Pause → edit → Activate for operator changes; Activate always
    rebalances. This path remains for any allowed in-place capacity write.
    """
    if sequence.status != SequenceStatus.ACTIVE:
        return 0
    if previous_signature is not None and capacity_schedule_signature(sequence) == previous_signature:
        return 0
    from apps.email_campaigns.services.enrollment import (
        rebalance_sequence_send_schedule,
    )

    return rebalance_sequence_send_schedule(sequence)


def rebalance_active_sequences_using_mailbox(
    *,
    workspace_id,
    mailbox_id,
) -> int:
    """
    Rebalance every ACTIVE sequence in the workspace that includes this mailbox
    in its sender pool (or as primary sender_connection).

    Used when a mailbox daily_send_limit changes capacity for campaigns that
    are already running (only if those edits are allowed).
    """
    from apps.email_campaigns.services.enrollment import (
        rebalance_sequence_send_schedule,
    )

    total = 0
    for sequence in active_sequences_using_mailbox(
        workspace_id=workspace_id,
        mailbox_id=mailbox_id,
    ):
        total += rebalance_sequence_send_schedule(sequence)
    return total


@transaction.atomic
def duplicate_sequence(sequence: EmailSequence, *, user=None) -> EmailSequence:
    """
    Clone a sequence into draft with steps, pool, and audience settings.
    Does not copy enrollments or send history.
    """
    clone = EmailSequence.objects.create(
        workspace_id=sequence.workspace_id,
        name=f'{sequence.name} (copy)',
        description=sequence.description or '',
        status=SequenceStatus.DRAFT,
        sender_connection=sequence.sender_connection,
        sender_pool=list(sequence.sender_pool or []),
        trigger_type=sequence.trigger_type,
        trigger_conditions=dict(sequence.trigger_conditions or {}),
        send_window_start=sequence.send_window_start,
        send_window_end=sequence.send_window_end,
        send_weekdays=list(sequence.send_weekdays or []),
        timezone=sequence.timezone or 'UTC',
        require_consent=bool(sequence.require_consent),
        created_by=user or sequence.created_by,
    )
    steps = list(sequence.steps.all().order_by('step_order'))
    SequenceStep.objects.bulk_create(
        [
            SequenceStep(
                sequence=clone,
                step_order=step.step_order,
                delay_days=step.delay_days,
                delay_hours=step.delay_hours,
                subject=step.subject,
                body_html=step.body_html,
                email_template=step.email_template,
                signature_id=step.signature_id,
                signature_name=step.signature_name,
                signature_html=step.signature_html,
                signature_size=step.signature_size,
                is_enabled=step.is_enabled,
            )
            for step in steps
        ]
    )
    return clone
