"""Campaign and sequence analytics derived from enrollments, recipients, and send logs."""

from __future__ import annotations

from django.db.models import Count, Q
from django.utils import timezone

from apps.email_campaigns.models import (
    CampaignRecipientStatus,
    CampaignStatus,
    EmailCampaign,
    EmailCampaignRecipient,
    EmailSendLog,
    EmailSequence,
    EnrollmentStatus,
    SendLogStatus,
    SequenceEnrollment,
)
from apps.email_campaigns.services.broadcast import estimate_send
from apps.email_campaigns.services.enrollment import sequence_daily_capacity
from apps.email_campaigns.services.template_render import render_email_content


def _rate(part: int, whole: int) -> float:
    if whole <= 0:
        return 0.0
    return round((part / whole) * 100, 1)


def _lead_display_name(lead) -> str:
    if lead is None:
        return ''
    return (
        getattr(lead, 'display_name', None)
        or ' '.join(
            p
            for p in (
                getattr(lead, 'first_name', None) or '',
                getattr(lead, 'last_name', None) or '',
            )
            if p
        ).strip()
        or ''
    )


def _rendered_body(step, lead, workspace, mailbox) -> str | None:
    """Step body with this lead's variables filled in, as the sender renders it."""
    if step is None or lead is None:
        return None
    _, body_html = render_email_content(
        subject=step.subject,
        body_html=step.body_html,
        lead=lead,
        workspace=workspace,
        email_template=step.email_template,
        mailbox=mailbox,
    )
    return body_html


def list_sequence_upcoming_sends(
    sequence: EmailSequence,
    *,
    limit: int = 5,
    offset: int = 0,
) -> dict:
    """Upcoming step sends for active enrollments, ordered by next_send_at."""
    base_qs = SequenceEnrollment.objects.filter(
        sequence=sequence,
        status=EnrollmentStatus.ACTIVE,
        next_send_at__isnull=False,
    )
    total = base_qs.count()
    step_by_order = {
        step.step_order: step for step in sequence.steps.all().order_by('step_order')
    }
    offset = max(0, int(offset or 0))
    limit = max(1, int(limit or 5))
    rows = []
    for enrollment in (
        base_qs.select_related('lead', 'sender_connection')
        .order_by('next_send_at', 'enrolled_at')[offset : offset + limit]
    ):
        step = step_by_order.get(enrollment.current_step_order)
        lead = enrollment.lead
        rows.append(
            {
                'enrollment_id': str(enrollment.id),
                'lead_id': str(enrollment.lead_id) if enrollment.lead_id else None,
                'lead_name': _lead_display_name(lead) or None,
                'lead_email': (getattr(lead, 'email', None) or None) if lead else None,
                'step_order': enrollment.current_step_order,
                'subject': step.subject if step else None,
                'body_html': _rendered_body(
                    step, lead, sequence.workspace, enrollment.sender_connection
                ),
                'next_send_at': enrollment.next_send_at.isoformat()
                if enrollment.next_send_at
                else None,
            }
        )
    return {
        'kind': 'upcoming',
        'total': total,
        'limit': limit,
        'offset': offset,
        'results': rows,
    }


def list_sequence_recently_sent(
    sequence: EmailSequence,
    *,
    limit: int = 5,
    offset: int = 0,
) -> dict:
    """Recently sent sequence emails, newest first."""
    base_qs = EmailSendLog.objects.filter(
        sequence_enrollment__sequence=sequence,
        status=SendLogStatus.SENT,
        sent_at__isnull=False,
    )
    total = base_qs.count()
    offset = max(0, int(offset or 0))
    limit = max(1, int(limit or 5))
    rows = []
    for log in (
        base_qs.select_related('lead', 'sequence_step', 'mailbox_connection')
        .order_by('-sent_at')[offset : offset + limit]
    ):
        lead = log.lead
        step = log.sequence_step
        rows.append(
            {
                'log_id': str(log.id),
                'lead_id': str(log.lead_id) if log.lead_id else None,
                'lead_name': _lead_display_name(lead) or None,
                'lead_email': log.recipient_email or None,
                'step_order': step.step_order if step else None,
                'subject': step.subject if step else None,
                'body_html': _rendered_body(
                    step, lead, sequence.workspace, log.mailbox_connection
                ),
                'sent_at': log.sent_at.isoformat() if log.sent_at else None,
                'opened': bool(log.opened_at),
                'clicked': bool(log.clicked_at),
                'bounced': bool(log.bounced_at),
                'unsubscribed': bool(log.unsubscribed_at),
                'bounce_type': (log.bounce_type or '') or None,
            }
        )
    return {
        'kind': 'recent',
        'total': total,
        'limit': limit,
        'offset': offset,
        'results': rows,
    }


def build_sequence_analytics(
    sequence: EmailSequence,
    *,
    upcoming_limit: int = 5,
    recent_limit: int = 5,
) -> dict:
    enrollments = SequenceEnrollment.objects.filter(sequence=sequence)
    enrollment_counts = enrollments.aggregate(
        enrolled=Count('id', filter=~Q(status=EnrollmentStatus.REMOVED)),
        active=Count('id', filter=Q(status=EnrollmentStatus.ACTIVE)),
        completed=Count('id', filter=Q(status=EnrollmentStatus.COMPLETED)),
        replied=Count('id', filter=Q(status=EnrollmentStatus.REPLIED)),
        bounced=Count('id', filter=Q(status=EnrollmentStatus.BOUNCED)),
        unsubscribed=Count('id', filter=Q(status=EnrollmentStatus.UNSUBSCRIBED)),
        paused=Count('id', filter=Q(status=EnrollmentStatus.PAUSED)),
        failed=Count('id', filter=Q(status=EnrollmentStatus.FAILED)),
        removed=Count('id', filter=Q(status=EnrollmentStatus.REMOVED)),
    )

    total = enrollment_counts['enrolled'] or 0
    active = enrollment_counts['active'] or 0
    paused = enrollment_counts['paused'] or 0
    completed = enrollment_counts['completed'] or 0
    in_sequence = active + paused
    finished = (
        completed
        + (enrollment_counts['replied'] or 0)
        + (enrollment_counts['unsubscribed'] or 0)
        + (enrollment_counts['bounced'] or 0)
        + (enrollment_counts['failed'] or 0)
    )

    logs = EmailSendLog.objects.filter(sequence_enrollment__sequence=sequence)
    log_totals = logs.aggregate(
        sent=Count('id', filter=Q(status=SendLogStatus.SENT)),
        failed=Count('id', filter=Q(status=SendLogStatus.FAILED)),
        opened=Count('id', filter=Q(opened_at__isnull=False)),
        clicked=Count('id', filter=Q(clicked_at__isnull=False)),
        replied=Count('id', filter=Q(replied_at__isnull=False)),
        bounced=Count('id', filter=Q(bounced_at__isnull=False)),
        unsubscribed=Count('id', filter=Q(unsubscribed_at__isnull=False)),
        hard_bounced=Count(
            'id',
            filter=Q(bounced_at__isnull=False) & (Q(bounce_type='hard') | Q(bounce_type='')),
        ),
    )
    sent = log_totals['sent'] or 0
    opened = log_totals['opened'] or 0
    clicked = log_totals['clicked'] or 0

    # current_step_order == N means waiting for / about to send step N.
    now = timezone.now()
    active_on_steps = enrollments.filter(status=EnrollmentStatus.ACTIVE)
    waiting_by_step = {
        row['current_step_order']: row['n']
        for row in active_on_steps.values('current_step_order').annotate(n=Count('id'))
    }
    due_by_step = {
        row['current_step_order']: row['n']
        for row in active_on_steps.filter(
            Q(next_send_at__isnull=True) | Q(next_send_at__lte=now)
        )
        .values('current_step_order')
        .annotate(n=Count('id'))
    }
    scheduled_by_step = {
        row['current_step_order']: row['n']
        for row in active_on_steps.filter(next_send_at__gt=now)
        .values('current_step_order')
        .annotate(n=Count('id'))
    }

    steps = []
    ordered_steps = list(sequence.steps.all().order_by('step_order'))
    for step in ordered_steps:
        step_logs = logs.filter(sequence_step=step)
        step_agg = step_logs.aggregate(
            sent=Count('id', filter=Q(status=SendLogStatus.SENT)),
            opened=Count('id', filter=Q(opened_at__isnull=False)),
            clicked=Count('id', filter=Q(clicked_at__isnull=False)),
            replied=Count('id', filter=Q(replied_at__isnull=False)),
            bounced=Count('id', filter=Q(bounced_at__isnull=False)),
            unsubscribed=Count('id', filter=Q(unsubscribed_at__isnull=False)),
            unique_recipients=Count(
                'sequence_enrollment_id',
                filter=Q(status=SendLogStatus.SENT),
                distinct=True,
            ),
        )
        step_sent = step_agg['sent'] or 0
        passed = step_agg['unique_recipients'] or 0
        waiting = waiting_by_step.get(step.step_order, 0)
        waiting_due = due_by_step.get(step.step_order, 0)
        waiting_scheduled = scheduled_by_step.get(step.step_order, 0)
        # Active enrollments still earlier in the funnel (have not reached this step yet).
        yet_to_reach = enrollments.filter(
            status=EnrollmentStatus.ACTIVE,
            current_step_order__lt=step.step_order,
        ).count()
        # Received this step already and moved on (or finished after this step).
        moved_past = enrollments.filter(
            Q(status=EnrollmentStatus.COMPLETED)
            | Q(
                status=EnrollmentStatus.ACTIVE,
                current_step_order__gt=step.step_order,
            )
            | Q(
                status__in=[
                    EnrollmentStatus.REPLIED,
                    EnrollmentStatus.UNSUBSCRIBED,
                    EnrollmentStatus.BOUNCED,
                    EnrollmentStatus.FAILED,
                    EnrollmentStatus.PAUSED,
                ],
                current_step_order__gt=step.step_order,
            )
        ).count()

        next_due = (
            active_on_steps.filter(
                current_step_order=step.step_order,
                next_send_at__isnull=False,
            )
            .order_by('next_send_at')
            .values_list('next_send_at', flat=True)
            .first()
        )

        steps.append(
            {
                'step_id': str(step.id),
                'step_order': step.step_order,
                'subject': step.subject,
                'sent': step_sent,
                'passed': passed,
                'waiting': waiting,
                'waiting_due': waiting_due,
                'waiting_scheduled': waiting_scheduled,
                'next_send_at': next_due.isoformat() if next_due else None,
                'yet_to_reach': yet_to_reach,
                'moved_past': moved_past,
                'opened': step_agg['opened'] or 0,
                'clicked': step_agg['clicked'] or 0,
                'replied': step_agg['replied'] or 0,
                'bounced': step_agg.get('bounced') or 0,
                'unsubscribed': step_agg.get('unsubscribed') or 0,
                'unsubscribe_rate': _rate(step_agg.get('unsubscribed') or 0, step_sent),
                'open_rate': _rate(step_agg['opened'] or 0, step_sent),
                'click_rate': _rate(step_agg['clicked'] or 0, step_sent),
            }
        )

    # Pending step sends still due for active enrollments (one pending email each).
    pending_sends = active

    upcoming_payload = list_sequence_upcoming_sends(
        sequence, limit=upcoming_limit
    )
    recent_payload = list_sequence_recently_sent(sequence, limit=recent_limit)

    return {
        'sequence_id': str(sequence.id),
        'funnel': {
            'enrolled': total,
            'in_sequence': in_sequence,
            'active': active,
            'paused': paused,
            'completed': completed,
            'finished': finished,
            'pending_sends': pending_sends,
            'remaining_in_pipeline': in_sequence,
        },
        'enrollments': {
            'total': total,
            'active': active,
            'completed': completed,
            'replied': enrollment_counts['replied'] or 0,
            'bounced': enrollment_counts['bounced'] or 0,
            'unsubscribed': enrollment_counts['unsubscribed'] or 0,
            'paused': paused,
            'failed': enrollment_counts['failed'] or 0,
        },
        'sends': {
            'sent': sent,
            'failed': log_totals['failed'] or 0,
            'opened': opened,
            'clicked': clicked,
            'replied': log_totals['replied'] or 0,
            'bounced': log_totals['bounced'] or 0,
            'hard_bounced': log_totals['hard_bounced'] or 0,
            'unsubscribed': log_totals['unsubscribed'] or 0,
            'unsubscribe_rate': _rate(log_totals['unsubscribed'] or 0, sent),
            'open_rate': _rate(opened, sent),
            'click_rate': _rate(clicked, sent),
            'bounce_rate': _rate(log_totals['hard_bounced'] or 0, sent),
        },
        'steps': steps,
        'upcoming': upcoming_payload['results'],
        'upcoming_total': upcoming_payload['total'],
        'recently_sent': recent_payload['results'],
        'recently_sent_total': recent_payload['total'],
        'schedule': {
            'daily_capacity': sequence_daily_capacity(sequence),
        },
    }


def build_broadcast_analytics(campaign: EmailCampaign) -> dict:
    recipients = EmailCampaignRecipient.objects.filter(campaign=campaign)
    recip_counts = recipients.aggregate(
        total=Count('id'),
        pending=Count('id', filter=Q(status=CampaignRecipientStatus.PENDING)),
        sent=Count('id', filter=Q(status=CampaignRecipientStatus.SENT)),
        failed=Count('id', filter=Q(status=CampaignRecipientStatus.FAILED)),
        skipped=Count('id', filter=Q(status=CampaignRecipientStatus.SKIPPED)),
    )

    total = recip_counts['total'] or campaign.total_recipients or 0
    pending = recip_counts['pending'] or 0
    sent_recip = recip_counts['sent'] or 0
    failed = recip_counts['failed'] or 0
    skipped = recip_counts['skipped'] or 0

    # Prefer frozen counts; fall back to campaign counters / audience estimate.
    if total == 0 and campaign.status == CampaignStatus.DRAFT:
        estimate = estimate_send(campaign)
        total = estimate.get('recipient_count') or 0
        pending = total
    else:
        estimate = estimate_send(campaign)

    logs = EmailSendLog.objects.filter(campaign=campaign)
    log_totals = logs.aggregate(
        sent=Count('id', filter=Q(status=SendLogStatus.SENT)),
        failed=Count('id', filter=Q(status=SendLogStatus.FAILED)),
        opened=Count('id', filter=Q(opened_at__isnull=False)),
        clicked=Count('id', filter=Q(clicked_at__isnull=False)),
    )
    sent_logs = log_totals['sent'] or sent_recip
    opened = log_totals['opened'] or 0
    clicked = log_totals['clicked'] or 0

    return {
        'campaign_id': str(campaign.id),
        'status': campaign.status,
        'pipeline': {
            'total': total,
            'sent': sent_recip or sent_logs,
            'pending': pending,
            'failed': failed,
            'skipped': skipped,
            'remaining': pending,
            'progress_pct': _rate(sent_recip or sent_logs, total) if total else 0.0,
        },
        'pace': {
            'daily_capacity': estimate.get('daily_capacity') or 0,
            'remaining_today': estimate.get('remaining_today') or 0,
            'estimated_days': estimate.get('estimated_days'),
            'mailbox_count': estimate.get('mailbox_count') or 0,
            'per_mailbox_daily_limit': estimate.get('per_mailbox_daily_limit'),
            'timezone': estimate.get('timezone'),
            'send_window_start': estimate.get('send_window_start'),
            'send_window_end': estimate.get('send_window_end'),
            'per_mailbox': estimate.get('per_mailbox') or [],
        },
        'sends': {
            'sent': sent_logs,
            'failed': log_totals['failed'] or failed,
            'opened': opened,
            'clicked': clicked,
            'open_rate': _rate(opened, sent_logs),
            'click_rate': _rate(clicked, sent_logs),
        },
        'audience': {
            'view_id': (campaign.audience_filter or {}).get('view_id'),
            'view_title': (campaign.audience_filter or {}).get('view_title'),
        },
    }
