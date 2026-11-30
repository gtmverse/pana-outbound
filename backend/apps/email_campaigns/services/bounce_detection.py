"""Detect hard bounces and stop sequence enrollments."""

from __future__ import annotations

import logging

from django.db.models import F
from django.utils import timezone

from apps.email_campaigns.models import (
    EnrollmentStatus,
    MailboxConnectionStatus,
    MailboxProvider,
    SendLogStatus,
    SequenceEnrollment,
    UnsubscribeSource,
)
from apps.email_campaigns.services.gmail_adapter import gmail_thread_has_bounce
from apps.email_campaigns.services.outlook_adapter import outlook_conversation_has_bounce
from apps.email_campaigns.services.token_refresh import (
    TransientProviderError,
    ensure_valid_access_token,
)
from apps.email_campaigns.services.unsubscribe import record_unsubscribe

logger = logging.getLogger(__name__)


def mark_enrollment_bounced(
    enrollment: SequenceEnrollment,
    send_log,
    *,
    bounce_type: str = 'hard',
) -> None:
    """Record bounce on send log; hard bounce stops enrollment and suppresses address."""
    now = timezone.now()
    kind = (bounce_type or 'hard').strip().lower()
    if kind not in ('hard', 'soft'):
        kind = 'hard'

    if send_log:
        fields = []
        if not send_log.bounced_at:
            send_log.bounced_at = now
            fields.append('bounced_at')
        if send_log.bounce_type != kind:
            send_log.bounce_type = kind
            fields.append('bounce_type')
        if fields:
            send_log.save(update_fields=fields)

    if kind != 'hard':
        return

    if enrollment.status == EnrollmentStatus.ACTIVE:
        enrollment.status = EnrollmentStatus.BOUNCED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])

    email = (
        (enrollment.lead.email if enrollment.lead_id else '')
        or (send_log.recipient_email if send_log else '')
        or ''
    ).strip()
    if email:
        record_unsubscribe(
            enrollment.sequence.workspace_id,
            email,
            source=UnsubscribeSource.BOUNCE,
        )


def check_enrollment_for_bounce(enrollment: SequenceEnrollment) -> bool:
    """
    Poll provider inbox/thread for a bounce of the latest sent email.
    Returns True if a hard bounce stopped the enrollment.
    """
    if enrollment.status != EnrollmentStatus.ACTIVE:
        return False

    connection = enrollment.sender_connection
    log = (
        enrollment.send_logs.filter(status=SendLogStatus.SENT)
        .select_related('mailbox_connection')
        .order_by('-sent_at', '-created_at')
        .first()
    )
    if not log:
        return False
    if not connection:
        connection = log.mailbox_connection
    if not connection:
        return False
    if connection.status in (
        MailboxConnectionStatus.DISCONNECTED,
        MailboxConnectionStatus.EXPIRED,
    ):
        return False
    if log.bounced_at and (log.bounce_type or 'hard') == 'hard':
        mark_enrollment_bounced(enrollment, log, bounce_type=log.bounce_type or 'hard')
        return enrollment.status == EnrollmentStatus.BOUNCED

    try:
        bounce_kind = None
        if connection.provider == MailboxProvider.SMTP:
            bounce_kind = _check_smtp_imap_bounce(connection, log)
        elif connection.provider == MailboxProvider.GMAIL:
            access_token = ensure_valid_access_token(connection)
            bounce_kind = gmail_thread_has_bounce(
                access_token,
                thread_id=log.provider_thread_id,
                our_message_id=log.provider_message_id,
                mime_message_id=log.mime_message_id,
            )
        elif connection.provider == MailboxProvider.OUTLOOK:
            access_token = ensure_valid_access_token(connection)
            bounce_kind = outlook_conversation_has_bounce(
                access_token,
                conversation_id=log.provider_thread_id,
                our_message_id=log.provider_message_id,
                mime_message_id=log.mime_message_id,
            )

        if bounce_kind:
            mark_enrollment_bounced(enrollment, log, bounce_type=bounce_kind)
            return bounce_kind == 'hard' and enrollment.status == EnrollmentStatus.BOUNCED
    except ValueError as exc:
        if 'reconnect required' in str(exc).lower():
            logger.info(
                'Skipping bounce check for enrollment %s: mailbox reconnect required',
                enrollment.id,
            )
            return False
        logger.exception('Failed bounce check for enrollment %s', enrollment.id)
    except TransientProviderError:
        logger.warning(
            'Transient error checking bounce for enrollment %s',
            enrollment.id,
            exc_info=True,
        )
    except Exception:
        logger.exception('Failed bounce check for enrollment %s', enrollment.id)
    return False


def _check_smtp_imap_bounce(connection, log) -> str | None:
    from apps.email_campaigns.services.imap_adapter import (
        imap_has_bounce,
        imap_settings_from_connection,
    )
    from apps.email_campaigns.services.smtp_adapter import SmtpValidationError

    mime_id = (log.mime_message_id or '').strip()
    if not mime_id:
        return None
    try:
        settings = imap_settings_from_connection(connection)
    except SmtpValidationError:
        logger.warning(
            'SMTP mailbox %s has invalid IMAP settings for bounce check',
            connection.id,
            exc_info=True,
        )
        return None
    if not settings:
        return None
    return imap_has_bounce(
        settings,
        mime_message_id=mime_id,
        recipient_email=log.recipient_email or '',
        sent_at=log.sent_at or log.created_at,
    )


def process_sequence_bounce_checks(limit: int = 200) -> dict:
    """Check active enrollments with recent sends for hard bounces."""
    qs = (
        SequenceEnrollment.objects.filter(status=EnrollmentStatus.ACTIVE)
        .filter(send_logs__status=SendLogStatus.SENT)
        .select_related('lead', 'sender_connection', 'sequence')
        .distinct()
        .order_by(
            F('last_engagement_check_at').asc(nulls_first=True),
            'last_sent_at',
            'id',
        )[:limit]
    )
    checked = 0
    stopped = 0
    for enrollment in qs:
        checked += 1
        if check_enrollment_for_bounce(enrollment):
            stopped += 1
        enrollment.last_engagement_check_at = timezone.now()
        enrollment.save(update_fields=['last_engagement_check_at'])
    return {'checked': checked, 'stopped': stopped}
