
from __future__ import annotations

import logging
from typing import Any, Iterable

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone

from apps.linkedin_campaigns.models import (
    DISPATCHABLE_ENROLLMENT_STATUSES,
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInStepExecution,
    LinkedInStepExecutionStatus,
)
from apps.linkedin_campaigns.services.progressive_scheduler import (
    PENDING_ENROLLMENT_STATUSES,
    _resolve_daily_limit_for_connection,
)
from apps.linkedin_campaigns.services.sender_pool import (
    normalize_action_type,
    normalize_connection_pool,
)

logger = logging.getLogger(__name__)

NO_AVAILABLE_SENDER = 'no_available_sender_account'

INVITE_ACTION_TYPES = ('connection_request', 'invite')

REASSIGNABLE_SEQUENCE_STATUSES = (
    LinkedInSequenceStatus.DRAFT,
    LinkedInSequenceStatus.SCHEDULED,
    LinkedInSequenceStatus.ACTIVE,
    LinkedInSequenceStatus.RUNNING,
    LinkedInSequenceStatus.PAUSED,
)

REASSIGN_BATCH_SIZE = 250



def relationship_connection(enrollment) -> LinkedInConnection | None:
    execution = (
        LinkedInStepExecution.objects.filter(
            enrollment=enrollment,
            step__action_type__in=INVITE_ACTION_TYPES,
            status=LinkedInStepExecutionStatus.SUCCESS,
            sender_connection__isnull=False,
        )
        .select_related('sender_connection')
        .order_by('-completed_at', '-created_at')
        .first()
    )
    if execution is not None:
        return execution.sender_connection

    log = (
        LinkedInSendLog.objects.filter(
            sequence_enrollment=enrollment,
            sequence_step__action_type__in=INVITE_ACTION_TYPES,
            status=LinkedInSendLogStatus.SENT,
            sender_connection__isnull=False,
        )
        .select_related('sender_connection')
        .order_by('-sent_at', '-created_at')
        .first()
    )
    return log.sender_connection if log is not None else None


def _is_usable(connection: LinkedInConnection | None) -> bool:
    return bool(
        connection
        and connection.status == LinkedInConnectionStatus.CONNECTED
        and connection.unipile_account_id
    )


def acceptance_connection(enrollment, *, fallback=None) -> LinkedInConnection | None:
    original = relationship_connection(enrollment)
    if _is_usable(original):
        return original
    if original is not None:
        logger.info(
            'Original inviting account %s for enrollment %s is no longer usable — '
            'falling back to the current sender for the acceptance check.',
            original.id, enrollment.id,
        )
    return fallback



def available_sender_accounts(
    sequence: LinkedInSequence,
    *,
    exclude_ids: Iterable = (),
) -> list[LinkedInConnection]:
    pool = normalize_connection_pool(sequence.sender_pool)
    ids = [entry['connection_id'] for entry in pool]
    if not ids and sequence.sender_connection_id:
        ids = [str(sequence.sender_connection_id)]

    excluded = {str(value) for value in exclude_ids or ()}
    ids = [cid for cid in ids if cid not in excluded]
    if not ids:
        return []

    by_id = {
        str(conn.id): conn
        for conn in LinkedInConnection.objects.filter(
            workspace_id=sequence.workspace_id,
            id__in=ids,
            status=LinkedInConnectionStatus.CONNECTED,
        ).exclude(unipile_account_id='')
    }
    return [by_id[cid] for cid in ids if cid in by_id]



def _bucket_for(enrollment) -> str:
    return normalize_action_type(getattr(enrollment.current_step, 'action_type', None))


def _capacity(connection: LinkedInConnection, bucket: str) -> int:
    return max(1, _resolve_daily_limit_for_connection(
        connection, bucket if bucket != 'other' else None,
    ))


def _current_load(sequence: LinkedInSequence, targets: list[LinkedInConnection]) -> dict:
    load: dict[tuple[Any, str], int] = {}
    rows = (
        LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence,
            sender_connection__in=targets,
            status__in=PENDING_ENROLLMENT_STATUSES,
        )
        .order_by()
        .values('sender_connection_id', 'current_step__action_type')
        .annotate(n=Count('id'))
    )
    for row in rows:
        key = (row['sender_connection_id'], normalize_action_type(row['current_step__action_type']))
        load[key] = load.get(key, 0) + row['n']
    return load


def _pick_target(targets: list[LinkedInConnection], bucket: str, load: dict) -> LinkedInConnection:
    def ratio(conn: LinkedInConnection) -> tuple[float, str]:
        used = load.get((conn.id, bucket), 0)
        return ((used + 1) / _capacity(conn, bucket), str(conn.id))

    return min(targets, key=ratio)



def is_recoverably_blocked(enrollment) -> bool:
    return (
        enrollment.status == LinkedInEnrollmentStatus.PAUSED
        and NO_AVAILABLE_SENDER in (enrollment.error_message or '')
    )


def block_enrollment_without_sender(enrollment) -> None:
    if is_recoverably_blocked(enrollment):
        return
    enrollment.status = LinkedInEnrollmentStatus.PAUSED
    enrollment.next_send_at = None
    enrollment.error_message = NO_AVAILABLE_SENDER
    enrollment.save(update_fields=['status', 'next_send_at', 'error_message'])
    logger.warning(
        'Enrollment %s has no available sender account — parked as %s.',
        enrollment.id, NO_AVAILABLE_SENDER,
    )


def pick_replacement_sender(
    sequence: LinkedInSequence,
    *,
    exclude_ids: Iterable = (),
    action_type: str | None = None,
) -> LinkedInConnection | None:
    targets = available_sender_accounts(sequence, exclude_ids=exclude_ids)
    if not targets:
        return None
    bucket = normalize_action_type(action_type)
    return _pick_target(targets, bucket, _current_load(sequence, targets))



def _reassign_open_executions(enrollment, connection) -> int:
    return LinkedInStepExecution.objects.filter(
        enrollment=enrollment,
        status__in=(
            LinkedInStepExecutionStatus.SCHEDULED,
            LinkedInStepExecutionStatus.RUNNING,
        ),
    ).update(sender_connection=connection)


def _affected_enrollment_ids(sequence: LinkedInSequence, available_ids: set[str]) -> list:
    candidates = LinkedInSequenceEnrollment.objects.filter(sequence=sequence).filter(
        Q(status__in=DISPATCHABLE_ENROLLMENT_STATUSES)
        | Q(
            status=LinkedInEnrollmentStatus.PAUSED,
            error_message__contains=NO_AVAILABLE_SENDER,
        )
    ).values_list('id', 'sender_connection_id', 'status', 'error_message')

    affected = []
    for enrollment_id, connection_id, status, error_message in candidates:
        blocked = (
            status == LinkedInEnrollmentStatus.PAUSED
            and NO_AVAILABLE_SENDER in (error_message or '')
        )
        if blocked or connection_id is None or str(connection_id) not in available_ids:
            affected.append(enrollment_id)
    return affected


def reassign_enrollments_from_sender_account(
    sequence: LinkedInSequence,
    unavailable_account_ids: Iterable | None = None,
    *,
    reschedule: bool = True,
) -> dict:
    targets = available_sender_accounts(sequence, exclude_ids=unavailable_account_ids or ())
    available_ids = {str(conn.id) for conn in targets}

    affected_ids = _affected_enrollment_ids(sequence, available_ids)
    result = {
        'sequence_id': str(sequence.id),
        'reassigned': 0,
        'blocked': 0,
        'skipped_in_flight': 0,
        'by_account': {},
        'available_accounts': sorted(available_ids),
    }
    if not affected_ids:
        return result

    if not targets:
        for enrollment in LinkedInSequenceEnrollment.objects.filter(id__in=affected_ids):
            if enrollment.status in DISPATCHABLE_ENROLLMENT_STATUSES:
                block_enrollment_without_sender(enrollment)
                result['blocked'] += 1
        logger.warning(
            'Campaign %s has no usable sending account — %d enrollment(s) parked.',
            sequence.id, result['blocked'],
        )
        return result

    load = _current_load(sequence, targets)

    for start in range(0, len(affected_ids), REASSIGN_BATCH_SIZE):
        batch_ids = affected_ids[start:start + REASSIGN_BATCH_SIZE]
        with transaction.atomic():
            locked_ids = list(
                LinkedInSequenceEnrollment.objects.select_for_update(skip_locked=True)
                .filter(id__in=batch_ids, is_processing=False)
                .values_list('id', flat=True)
            )
            batch = list(
                LinkedInSequenceEnrollment.objects.filter(id__in=locked_ids)
                .select_related('current_step', 'sender_connection')
                .order_by('enrolled_at', 'id')
            )
            result['skipped_in_flight'] += len(batch_ids) - len(batch)

            live_targets = available_sender_accounts(
                sequence, exclude_ids=unavailable_account_ids or ()
            )
            if not live_targets:
                for enrollment in batch:
                    if enrollment.status in DISPATCHABLE_ENROLLMENT_STATUSES:
                        block_enrollment_without_sender(enrollment)
                        result['blocked'] += 1
                continue

            for enrollment in batch:
                bucket = _bucket_for(enrollment)
                target = _pick_target(live_targets, bucket, load)
                load[(target.id, bucket)] = load.get((target.id, bucket), 0) + 1

                update_fields = []
                if enrollment.sender_connection_id != target.id:
                    enrollment.sender_connection = target
                    update_fields.append('sender_connection')
                if is_recoverably_blocked(enrollment):
                    enrollment.status = LinkedInEnrollmentStatus.ACTIVE
                    enrollment.error_message = ''
                    update_fields += ['status', 'error_message']
                if update_fields:
                    enrollment.save(update_fields=update_fields)

                _reassign_open_executions(enrollment, target)
                result['reassigned'] += 1
                key = str(target.id)
                result['by_account'][key] = result['by_account'].get(key, 0) + 1

    if result['reassigned'] and reschedule:
        from apps.linkedin_campaigns.services.progressive_scheduler import (
            reschedule_sequence_enrollments_progressively,
        )
        try:
            reschedule_sequence_enrollments_progressively(
                sequence,
                preserve_scheduled_after=timezone.now(),
            )
        except Exception as exc:
            logger.exception(
                'Reassignment for campaign %s succeeded but rescheduling failed: %s',
                sequence.id, exc,
            )

    logger.info(
        'Campaign %s reassignment: %d moved, %d blocked, %d skipped in flight (%s).',
        sequence.id, result['reassigned'], result['blocked'],
        result['skipped_in_flight'], result['by_account'],
    )
    return result


def reassign_enrollments_for_unavailable_connection(connection: LinkedInConnection) -> list[dict]:
    sequence_ids = (
        LinkedInSequenceEnrollment.objects.filter(
            sender_connection=connection,
            sequence__status__in=REASSIGNABLE_SEQUENCE_STATUSES,
        )
        .values_list('sequence_id', flat=True)
        .distinct()
    )
    results = []
    for sequence in LinkedInSequence.objects.filter(id__in=list(sequence_ids)):
        results.append(
            reassign_enrollments_from_sender_account(sequence, [connection.id])
        )
    return results
