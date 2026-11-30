
from __future__ import annotations

from typing import Any

from django.db.models import Count, Q
from django.db.models.functions import TruncDate

from apps.linkedin_campaigns.models import (
    LinkedInEnrollmentStatus,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
)


def get_sequence_analytics(sequence: LinkedInSequence) -> dict[str, Any]:
    enrollments_qs = sequence.enrollments.all()
    total_enrolled = enrollments_qs.count()

    status_counts = (
        enrollments_qs.values('status')
        .annotate(n=Count('id'))
    )
    by_status = {row['status']: row['n'] for row in status_counts}

    active = by_status.get(LinkedInEnrollmentStatus.ACTIVE, 0)
    completed = by_status.get(LinkedInEnrollmentStatus.COMPLETED, 0)
    paused = by_status.get(LinkedInEnrollmentStatus.PAUSED, 0)
    replied = by_status.get(LinkedInEnrollmentStatus.REPLIED, 0)
    unsubscribed = by_status.get(LinkedInEnrollmentStatus.UNSUBSCRIBED, 0)
    failed = by_status.get(LinkedInEnrollmentStatus.FAILED, 0)

    completion_rate = round((completed / total_enrolled * 100), 2) if total_enrolled > 0 else 0.0
    reply_rate = round((replied / total_enrolled * 100), 2) if total_enrolled > 0 else 0.0

    steps_data = []
    for step in sequence.steps.all().order_by('step_order'):
        logs = LinkedInSendLog.objects.filter(sequence_step=step)
        step_sent = logs.filter(status=LinkedInSendLogStatus.SENT).count()
        step_failed = logs.filter(status=LinkedInSendLogStatus.FAILED).count()
        step_replied = logs.filter(replied_at__isnull=False).count()

        step_reply_rate = round((step_replied / step_sent * 100), 2) if step_sent > 0 else 0.0

        steps_data.append({
            'step_id': str(step.id),
            'node_id': step.node_id,
            'step_order': step.step_order,
            'step_type': step.step_type,
            'action_type': step.action_type,
            'condition_type': step.condition_type,
            'sent_count': step_sent,
            'failed_count': step_failed,
            'replied_count': step_replied,
            'reply_rate': step_reply_rate,
        })

    daily_qs = (
        LinkedInSendLog.objects.filter(
            sequence_enrollment__sequence=sequence,
            sent_at__isnull=False,
        )
        .annotate(date=TruncDate('sent_at'))
        .values('date')
        .annotate(
            sent=Count('id', filter=Q(status=LinkedInSendLogStatus.SENT)),
            replied=Count('id', filter=Q(replied_at__isnull=False)),
            failed=Count('id', filter=Q(status=LinkedInSendLogStatus.FAILED)),
        )
        .order_by('date')
    )

    daily_series = [
        {
            'date': str(row['date']),
            'sent': row['sent'],
            'replied': row['replied'],
            'failed': row['failed'],
        }
        for row in daily_qs
    ]

    return {
        'sequence_id': str(sequence.id),
        'sequence_name': sequence.name,
        'status': sequence.status,
        'total_enrolled': total_enrolled,
        'active_count': active,
        'completed_count': completed,
        'paused_count': paused,
        'replied_count': replied,
        'unsubscribed_count': unsubscribed,
        'failed_count': failed,
        'completion_rate': completion_rate,
        'reply_rate': reply_rate,
        'steps': steps_data,
        'daily_series': daily_series,
    }
