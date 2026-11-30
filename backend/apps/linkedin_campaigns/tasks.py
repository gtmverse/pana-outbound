
from __future__ import annotations

import logging
from datetime import timedelta

from celery import shared_task
from django.utils import timezone

logger = logging.getLogger(__name__)


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=30,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def send_linkedin_sequence_step_task(self, enrollment_id: str):
    from apps.linkedin_campaigns.models import (
        DISPATCHABLE_ENROLLMENT_STATUSES,
        LinkedInSequenceEnrollment,
        LinkedInSequenceStatus,
    )
    from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step

    try:
        enrollment = LinkedInSequenceEnrollment.objects.select_related(
            'sequence',
            'sequence__workspace',
            'lead',
            'sender_connection',
            'sequence__sender_connection',
            'current_step',
        ).prefetch_related('sequence__steps').get(id=enrollment_id)
    except LinkedInSequenceEnrollment.DoesNotExist:
        return

    if (
        enrollment.sequence.status not in (LinkedInSequenceStatus.ACTIVE, LinkedInSequenceStatus.RUNNING)
        or enrollment.status not in DISPATCHABLE_ENROLLMENT_STATUSES
    ):
        enrollment.is_processing = False
        enrollment.save(update_fields=['is_processing'])
        return {'skipped': True, 'reason': 'not_active'}

    try:
        res = evaluate_next_sequence_step(enrollment)
        return res
    except Exception as exc:
        raise self.retry(exc=exc)
    finally:
        LinkedInSequenceEnrollment.objects.filter(id=enrollment_id).update(is_processing=False)


PROCESSING_LEASE = timedelta(hours=1)


def release_stale_processing_locks(now=None) -> int:
    from apps.linkedin_campaigns.models import (
        DISPATCHABLE_ENROLLMENT_STATUSES,
        LinkedInSequenceEnrollment,
    )

    cutoff = (now or timezone.now()) - PROCESSING_LEASE
    released = LinkedInSequenceEnrollment.objects.filter(
        is_processing=True,
        status__in=DISPATCHABLE_ENROLLMENT_STATUSES,
        next_send_at__isnull=False,
        next_send_at__lt=cutoff,
    ).update(is_processing=False)
    if released:
        logger.warning(
            'Released %d LinkedIn enrollment(s) whose worker never finished '
            '(is_processing held for over %s).', released, PROCESSING_LEASE,
        )
    return released


@shared_task
def process_due_linkedin_sequence_enrollments():
    from django.db import transaction
    from apps.linkedin_campaigns.models import (
        DISPATCHABLE_ENROLLMENT_STATUSES,
        LinkedInSequenceEnrollment,
        LinkedInSequenceStatus,
    )

    now = timezone.now()
    dispatched_ids = []

    release_stale_processing_locks(now)

    with transaction.atomic():
        due_qs = LinkedInSequenceEnrollment.objects.select_for_update(skip_locked=True).filter(
            status__in=DISPATCHABLE_ENROLLMENT_STATUSES,
            sequence__status__in=[LinkedInSequenceStatus.ACTIVE, LinkedInSequenceStatus.RUNNING],
            is_processing=False,
            next_send_at__lte=now,
        ).order_by('next_send_at')[:200]

        due_ids = list(due_qs.values_list('id', flat=True))
        if due_ids:
            LinkedInSequenceEnrollment.objects.filter(id__in=due_ids).update(is_processing=True)
            dispatched_ids = due_ids

    for enrollment_id in dispatched_ids:
        send_linkedin_sequence_step_task.delay(str(enrollment_id))

    return {'processed': len(dispatched_ids)}


@shared_task
def process_linkedin_sequence_reply_checks():
    from apps.linkedin_campaigns.services.reply_detection import (
        process_linkedin_sequence_reply_checks as run_seq,
    )

    return {'sequence': run_seq(limit=100)}


@shared_task
def sync_linkedin_audience_sequence_enrollments():
    from apps.linkedin_campaigns.services.enrollment import (
        sync_active_audience_sequences,
    )

    return sync_active_audience_sequences()


@shared_task
def reset_linkedin_daily_send_counters():
    from datetime import date
    from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInSequence
    from apps.linkedin_campaigns.services.sender_pool import DAILY_COUNT_FIELDS

    today = date.today()

    conn_updated = LinkedInConnection.objects.exclude(
        daily_send_reset_at=today,
    ).update(daily_send_reset_at=today, **{f: 0 for f in DAILY_COUNT_FIELDS})

    seq_updated = LinkedInSequence.objects.exclude(
        daily_send_reset_at=today,
    ).update(daily_send_count=0, daily_send_reset_at=today)

    return {'conn_reset': conn_updated, 'seq_reset': seq_updated}
