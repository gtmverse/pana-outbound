"""Detect replies to sequence emails, persist them, and stop enrollments."""

from __future__ import annotations

from datetime import timezone as dt_timezone
import logging
from datetime import datetime, timedelta

from django.db.models import F, Max, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.email_campaigns.models import (
    EmailReply,
    EnrollmentStatus,
    MailboxConnectionStatus,
    MailboxProvider,
    SendLogStatus,
    SequenceEnrollment,
)
from apps.email_campaigns.services.gmail_adapter import (
    find_gmail_reply,
    get_gmail_message_meta,
)
from apps.email_campaigns.services.outlook_adapter import find_outlook_reply
from apps.email_campaigns.services.token_refresh import (
    TransientProviderError,
    ensure_valid_access_token,
)

logger = logging.getLogger(__name__)

# Single-step (and last-step) sequences mark enrollments COMPLETED right after
# send. Keep polling those for replies within this window so analytics "Replied"
# is not stuck at 0 after the sequence finishes.
#
# REPLIED enrollments stay in this window too so follow-up replies in the same
# thread are still detected for Campaign Inbox.
COMPLETED_REPLY_CHECK_DAYS = 14

_REPLY_ELIGIBLE_STATUSES = frozenset(
    {
        EnrollmentStatus.ACTIVE,
        EnrollmentStatus.COMPLETED,
        EnrollmentStatus.REPLIED,
    }
)


def _parse_received_at(value) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_naive(value):
            return timezone.make_aware(value, dt_timezone.utc)
        return value
    if isinstance(value, str) and value.strip():
        parsed = parse_datetime(value.replace('Z', '+00:00'))
        if parsed and timezone.is_naive(parsed):
            return timezone.make_aware(parsed, dt_timezone.utc)
        return parsed
    return None


def _resolve_check_connection(enrollment: SequenceEnrollment, send_log):
    """Prefer enrollment sticky mailbox, then the mailbox that sent the log."""
    for connection in (
        enrollment.sender_connection,
        getattr(send_log, 'mailbox_connection', None),
    ):
        if connection is None:
            continue
        if connection.status in (
            MailboxConnectionStatus.DISCONNECTED,
            MailboxConnectionStatus.EXPIRED,
        ):
            continue
        return connection
    return None


def store_detected_reply(enrollment: SequenceEnrollment, send_log, payload: dict) -> EmailReply:
    """Upsert EmailReply and mark send log / enrollment as replied."""
    now = timezone.now()
    provider_message_id = (payload.get('provider_message_id') or '')[:255]
    defaults = {
        'workspace_id': enrollment.sequence.workspace_id,
        'sequence_enrollment': enrollment,
        'mailbox_connection': enrollment.sender_connection
        or getattr(send_log, 'mailbox_connection', None),
        'mime_message_id': (payload.get('mime_message_id') or '')[:255],
        'from_email': (payload.get('from_email') or '')[:254],
        'from_name': (payload.get('from_name') or '')[:255],
        'subject': (payload.get('subject') or '')[:998],
        'snippet': payload.get('snippet') or '',
        'body_text': payload.get('body_text') or '',
        'body_html': payload.get('body_html') or '',
        'received_at': _parse_received_at(payload.get('received_at')) or now,
    }
    if provider_message_id:
        reply, _created = EmailReply.objects.update_or_create(
            send_log=send_log,
            provider_message_id=provider_message_id,
            defaults=defaults,
        )
    else:
        reply = EmailReply.objects.create(send_log=send_log, **defaults)

    if not send_log.replied_at:
        send_log.replied_at = reply.received_at or now
        send_log.save(update_fields=['replied_at'])

    enrollment_updates = []
    if enrollment.status in (
        EnrollmentStatus.ACTIVE,
        EnrollmentStatus.COMPLETED,
    ):
        enrollment.status = EnrollmentStatus.REPLIED
        enrollment.next_send_at = None
        enrollment_updates.extend(['status', 'next_send_at'])
    if enrollment.inbox_handled_at is not None:
        enrollment.inbox_handled_at = None
        enrollment_updates.append('inbox_handled_at')
    if enrollment_updates:
        enrollment.save(update_fields=list(dict.fromkeys(enrollment_updates)))

    return reply


def mark_enrollment_replied(enrollment: SequenceEnrollment, send_log, payload: dict | None = None) -> None:
    """Backward-compatible mark; prefer store_detected_reply when payload exists."""
    if payload:
        store_detected_reply(enrollment, send_log, payload)
        return
    now = timezone.now()
    if send_log and not send_log.replied_at:
        send_log.replied_at = now
        send_log.save(update_fields=['replied_at'])
    enrollment_updates = []
    if enrollment.status in (
        EnrollmentStatus.ACTIVE,
        EnrollmentStatus.COMPLETED,
    ):
        enrollment.status = EnrollmentStatus.REPLIED
        enrollment.next_send_at = None
        enrollment_updates.extend(['status', 'next_send_at'])
    if enrollment.inbox_handled_at is not None:
        enrollment.inbox_handled_at = None
        enrollment_updates.append('inbox_handled_at')
    if enrollment_updates:
        enrollment.save(update_fields=list(dict.fromkeys(enrollment_updates)))


def _ensure_gmail_thread_id(access_token: str, send_log) -> str:
    thread_id = (send_log.provider_thread_id or '').strip()
    if thread_id:
        return thread_id
    message_id = (send_log.provider_message_id or '').strip()
    if not message_id:
        return ''
    meta = get_gmail_message_meta(access_token, message_id)
    thread_id = (meta.get('thread_id') or '').strip()
    if thread_id:
        send_log.provider_thread_id = thread_id
        mime = (meta.get('mime_message_id') or '').strip()
        update_fields = ['provider_thread_id']
        if mime and not send_log.mime_message_id:
            send_log.mime_message_id = mime
            update_fields.append('mime_message_id')
        send_log.save(update_fields=update_fields)
    return thread_id


def _enrollment_still_in_reply_window(enrollment: SequenceEnrollment) -> bool:
    """ACTIVE always; COMPLETED/REPLIED only within the recent-activity window."""
    if enrollment.status == EnrollmentStatus.ACTIVE:
        return True
    if enrollment.status not in (
        EnrollmentStatus.COMPLETED,
        EnrollmentStatus.REPLIED,
    ):
        return False

    cutoff = timezone.now() - timedelta(days=COMPLETED_REPLY_CHECK_DAYS)
    last_sent = enrollment.last_sent_at
    if last_sent and last_sent >= cutoff:
        return True
    latest_reply = (
        EmailReply.objects.filter(sequence_enrollment=enrollment)
        .aggregate(latest=Max('received_at'))
        .get('latest')
    )
    return bool(latest_reply and latest_reply >= cutoff)


def _known_reply_ids(enrollment: SequenceEnrollment) -> tuple[set[str], set[str]]:
    rows = EmailReply.objects.filter(sequence_enrollment=enrollment).values_list(
        'provider_message_id',
        'mime_message_id',
    )
    providers: set[str] = set()
    mimes: set[str] = set()
    for provider_id, mime_id in rows:
        if provider_id:
            providers.add(provider_id)
        if mime_id:
            mimes.add(mime_id)
    return providers, mimes


def check_enrollment_for_reply(enrollment: SequenceEnrollment) -> bool:
    """
    Poll Gmail/Outlook/IMAP for new replies to the latest sequence send.

    Returns True if at least one new reply was stored.

    ACTIVE, recently COMPLETED, and REPLIED enrollments are eligible so
    follow-up replies in the same thread keep appearing in Campaign Inbox.
    """
    if enrollment.status not in _REPLY_ELIGIBLE_STATUSES:
        return False
    if not _enrollment_still_in_reply_window(enrollment):
        return False

    log = (
        enrollment.send_logs.filter(status=SendLogStatus.SENT)
        .select_related('mailbox_connection')
        .order_by('-sent_at', '-created_at')
        .first()
    )
    if not log:
        return False

    connection = _resolve_check_connection(enrollment, log)
    if not connection:
        return False

    lead_email = (enrollment.lead.email or log.recipient_email or '').strip()
    if not lead_email:
        return False

    known_providers, known_mimes = _known_reply_ids(enrollment)
    related_mimes = list(known_mimes)
    if log.mime_message_id:
        related_mimes.append(log.mime_message_id)

    try:
        if connection.provider == MailboxProvider.SMTP:
            return _check_smtp_imap_reply(
                enrollment,
                connection,
                log,
                lead_email,
                related_mime_message_ids=related_mimes,
                exclude_provider_message_ids=known_providers,
                exclude_mime_message_ids=known_mimes,
            )

        if connection.provider not in (MailboxProvider.GMAIL, MailboxProvider.OUTLOOK):
            return False

        access_token = ensure_valid_access_token(connection)
        payload = None
        if connection.provider == MailboxProvider.GMAIL:
            thread_id = _ensure_gmail_thread_id(access_token, log)
            payload = find_gmail_reply(
                access_token,
                thread_id=thread_id,
                our_provider_message_id=log.provider_message_id,
                our_mime_message_id=log.mime_message_id,
                lead_email=lead_email,
                related_mime_message_ids=related_mimes,
                exclude_provider_message_ids=known_providers,
                exclude_mime_message_ids=known_mimes,
            )
        elif connection.provider == MailboxProvider.OUTLOOK:
            payload = find_outlook_reply(
                access_token,
                conversation_id=log.provider_thread_id,
                our_provider_message_id=log.provider_message_id,
                our_mime_message_id=log.mime_message_id,
                lead_email=lead_email,
                related_mime_message_ids=related_mimes,
                exclude_provider_message_ids=known_providers,
                exclude_mime_message_ids=known_mimes,
            )
        if payload:
            store_detected_reply(enrollment, log, payload)
            return True
    except ValueError as exc:
        if 'reconnect required' in str(exc).lower():
            logger.info(
                'Skipping reply check for enrollment %s: mailbox reconnect required',
                enrollment.id,
            )
            return False
        logger.exception('Failed reply check for enrollment %s', enrollment.id)
    except TransientProviderError:
        logger.warning(
            'Transient error checking reply for enrollment %s',
            enrollment.id,
            exc_info=True,
        )
    except Exception:
        logger.exception('Failed reply check for enrollment %s', enrollment.id)
    return False


def _check_smtp_imap_reply(
    enrollment,
    connection,
    log,
    lead_email: str,
    *,
    related_mime_message_ids=None,
    exclude_provider_message_ids=None,
    exclude_mime_message_ids=None,
) -> bool:
    from apps.email_campaigns.services.imap_adapter import (
        imap_find_reply,
        imap_settings_from_connection,
    )
    from apps.email_campaigns.services.smtp_adapter import SmtpValidationError

    mime_id = (log.mime_message_id or '').strip()
    if not mime_id:
        return False

    try:
        settings = imap_settings_from_connection(connection)
    except SmtpValidationError:
        logger.warning(
            'SMTP mailbox %s has invalid IMAP settings for reply check',
            connection.id,
            exc_info=True,
        )
        return False
    if not settings:
        return False

    payload = imap_find_reply(
        settings,
        mime_message_id=mime_id,
        lead_email=lead_email,
        sent_at=log.sent_at or log.created_at,
        related_mime_message_ids=related_mime_message_ids,
        exclude_provider_message_ids=exclude_provider_message_ids,
        exclude_mime_message_ids=exclude_mime_message_ids,
    )
    if payload:
        store_detected_reply(enrollment, log, payload)
        return True
    return False


def process_sequence_reply_checks(limit: int = 200) -> dict:
    """Check active / recently completed / replied enrollments for inbound replies."""
    completed_since = timezone.now() - timedelta(days=COMPLETED_REPLY_CHECK_DAYS)
    qs = (
        SequenceEnrollment.objects.filter(
            Q(status=EnrollmentStatus.ACTIVE)
            | Q(
                status=EnrollmentStatus.COMPLETED,
                last_sent_at__gte=completed_since,
            )
            | Q(
                status=EnrollmentStatus.REPLIED,
                last_sent_at__gte=completed_since,
            )
            | Q(
                status=EnrollmentStatus.REPLIED,
                replies__received_at__gte=completed_since,
            )
        )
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
    found = 0
    for enrollment in qs:
        checked += 1
        if check_enrollment_for_reply(enrollment):
            found += 1
        enrollment.last_engagement_check_at = timezone.now()
        enrollment.save(update_fields=['last_engagement_check_at'])
    return {'checked': checked, 'stopped': found, 'found': found}
