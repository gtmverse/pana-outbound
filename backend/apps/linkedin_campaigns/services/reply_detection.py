import logging
from datetime import datetime, timedelta, timezone as dt_timezone

from django.conf import settings
from django.db.models import F, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.linkedin_campaigns.models import (
    LinkedInEnrollmentStatus,
    LinkedInMessageDirection,
    LinkedInMessageHistory,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInSequenceEnrollment,
)
from apps.linkedin_campaigns.services.unipile_client import Unipile, UnipileError
from apps.linkedin_campaigns.services.send_orchestrator import (
    _is_account_not_found_error,
    extract_linkedin_slug,
)

logger = logging.getLogger(__name__)

_REPLY_CLOCK_SKEW = timedelta(seconds=30)


def _unipile_configured() -> bool:
    dsn = (getattr(settings, 'UNIPILE_DSN', None) or '').strip()
    key = (getattr(settings, 'UNIPILE_API_KEY', None) or '').strip()
    return bool(dsn and key)


def _get_unipile_client() -> Unipile | None:
    if not _unipile_configured():
        return None
    try:
        return Unipile()
    except ValueError:
        return None


def _parse_message_timestamp(value) -> datetime | None:
    if value in (None, ''):
        return None

    raw = value
    if isinstance(raw, str):
        stripped = raw.strip()
        if stripped.replace('.', '', 1).isdigit():
            raw = float(stripped)
        else:
            parsed = parse_datetime(stripped)
            if parsed is None:
                return None
            if timezone.is_naive(parsed):
                parsed = parsed.replace(tzinfo=dt_timezone.utc)
            return parsed

    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        return None

    seconds = raw / 1000.0 if raw > 1e11 else float(raw)
    try:
        return datetime.fromtimestamp(seconds, tz=dt_timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None


def _is_inbound_message(msg) -> bool:
    if not isinstance(msg, dict) or 'is_sender' not in msg:
        return False
    raw = msg.get('is_sender')
    if isinstance(raw, str):
        return raw.strip().lower() in ('0', 'false', '')
    return not bool(raw)


def _find_replies_after(
    messages,
    after: datetime | None,
    *,
    context: str,
    exclude_message_ids=None,
) -> list[tuple[dict, datetime]]:
    """Every inbound message newer than ``after``, oldest first."""
    if after is None:
        logger.warning('Skipping reply check for %s — no outbound send to compare against', context)
        return []

    cutoff = after - _REPLY_CLOCK_SKEW
    skip_ids = {str(i) for i in (exclude_message_ids or []) if i}
    found = []
    for msg in messages or []:
        if not _is_inbound_message(msg):
            continue
        message_id = str(msg.get('id') or msg.get('message_id') or '')
        if message_id and message_id in skip_ids:
            continue
        sent_at = _parse_message_timestamp(msg.get('timestamp') or msg.get('created_at'))
        if sent_at is None:
            logger.warning(
                'Ignoring inbound message with unparsable timestamp for %s: %r',
                context, msg.get('timestamp') or msg.get('created_at'),
            )
            continue
        if sent_at > cutoff:
            found.append((msg, sent_at))
    found.sort(key=lambda pair: pair[1])
    return found


def _find_reply_after(messages, after, *, context: str, exclude_message_ids=None):
    found = _find_replies_after(
        messages, after, context=context, exclude_message_ids=exclude_message_ids,
    )
    return found[-1] if found else None


def _message_text(msg: dict) -> str:
    for key in ('text', 'body', 'content', 'message'):
        value = msg.get(key)
        if value:
            return str(value)
    return ''


def _record_inbound_history(msg: dict, reply_time: datetime, *, log, connection) -> None:
    from apps.linkedin_campaigns.models import LinkedInMessageHistory, LinkedInMessageDirection

    message_id = str(msg.get('id') or msg.get('message_id') or '')
    try:
        enrollment = log.sequence_enrollment
        if message_id and LinkedInMessageHistory.objects.filter(
            workspace_id=log.workspace_id,
            unipile_message_id=message_id,
        ).exists():
            return
        LinkedInMessageHistory.objects.create(
            workspace_id=log.workspace_id,
            lead=log.lead,
            sequence=enrollment.sequence if enrollment else None,
            enrollment=enrollment,
            sender_connection=connection,
            direction=LinkedInMessageDirection.INBOUND,
            action_type='inbound_reply',
            message_text=_message_text(msg),
            unipile_message_id=message_id,
            unipile_chat_id=log.unipile_chat_id or '',
            timestamp=reply_time,
        )
        if enrollment is not None and enrollment.inbox_handled_at is not None:
            enrollment.inbox_handled_at = None
            enrollment.save(update_fields=['inbox_handled_at'])
    except Exception as exc:
        logger.warning('Failed to record polled inbound reply for send log %s: %s', log.id, exc)


def _chat_matches_provider(chat: dict, provider_id: str) -> bool:
    attendees = chat.get('attendees_ids') or []
    if not isinstance(attendees, (list, tuple, set)):
        attendees = [attendees]
    return provider_id in attendees or chat.get('attendee_provider_id') == provider_id


def _is_chat_not_found_error(exc: Exception) -> bool:
    if not isinstance(exc, UnipileError) or exc.status != 404:
        return False
    body = exc.body
    detail = str(body.get('detail') or body.get('title') or '') if isinstance(body, dict) else str(body or '')
    return 'chat not found' in detail.lower()


def _forget_stale_chat_id(enrollment: LinkedInSequenceEnrollment, chat_id: str) -> None:
    if not chat_id:
        return
    LinkedInSendLog.objects.filter(
        lead_id=enrollment.lead_id,
        unipile_chat_id=chat_id,
    ).update(unipile_chat_id='')


def _resolve_chat_id_from_provider(client, connection, enrollment) -> str:
    slug = extract_linkedin_slug(enrollment.lead.linkedin_url)
    if not slug:
        return ''
    profile = client.get_profile(connection.unipile_account_id, slug)
    provider_id = profile.get('provider_id')
    if not provider_id:
        return ''

    chats = client.list_chats(connection.unipile_account_id, limit=20) or []
    for chat in chats:
        if _chat_matches_provider(chat, provider_id):
            found = chat.get('id') or chat.get('chat_id')
            if found:
                return found
    return ''


def _enrollment_outreach_started_at(enrollment: LinkedInSequenceEnrollment) -> datetime | None:
    first = (
        enrollment.send_logs.filter(
            status=LinkedInSendLogStatus.SENT,
            sent_at__isnull=False,
        )
        .order_by('sent_at')
        .values_list('sent_at', flat=True)
        .first()
    )
    return first or enrollment.enrolled_at


def mark_linkedin_enrollment_replied(enrollment: LinkedInSequenceEnrollment, send_log, reply_time=None) -> None:
    now = reply_time or timezone.now()
    lead_name = enrollment.lead.display_name or enrollment.lead.email or enrollment.lead.id
    if send_log and not send_log.replied_at:
        send_log.replied_at = now
        send_log.save(update_fields=['replied_at'])
    if enrollment.status == LinkedInEnrollmentStatus.ACTIVE and getattr(enrollment.sequence, 'stop_on_reply', True):
        enrollment.status = LinkedInEnrollmentStatus.REPLIED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        print(f"\n[LINKEDIN REPLY DETECTED] Reply detected from Lead {lead_name}! Sequence '{enrollment.sequence.name}' PAUSED & marked REPLIED.")


_LINKEDIN_REPLY_CHECK_DAYS = 14

# Leads can reply at any point after we reach out, including after the
# sequence has finished; only these statuses rule a conversation out.
_NO_REPLY_CHECK_STATUSES = (
    LinkedInEnrollmentStatus.UNSUBSCRIBED,
    LinkedInEnrollmentStatus.FAILED,
)


def check_linkedin_enrollment_for_reply(enrollment: LinkedInSequenceEnrollment) -> bool:
    """
    Poll Unipile for new inbound messages.

    ACTIVE enrollments, and any other reachable enrollment messaged or replied
    to in the last two weeks, are eligible so follow-up LinkedIn messages keep
    appearing in Campaign Inbox after the first reply or once the sequence ends.
    """
    if enrollment.status in _NO_REPLY_CHECK_STATUSES:
        return False

    if enrollment.status != LinkedInEnrollmentStatus.ACTIVE:
        cutoff = timezone.now() - timedelta(days=_LINKEDIN_REPLY_CHECK_DAYS)
        last_sent = enrollment.last_sent_at
        if not last_sent or last_sent < cutoff:
            recent_inbound = LinkedInMessageHistory.objects.filter(
                enrollment=enrollment,
                direction=LinkedInMessageDirection.INBOUND,
                timestamp__gte=cutoff,
            ).exists()
            if not recent_inbound:
                return False

    connection = enrollment.sender_connection or enrollment.sequence.sender_connection
    if not connection:
        return False

    sent_logs = (
        enrollment.send_logs.filter(status=LinkedInSendLogStatus.SENT)
        .order_by('-sent_at', '-created_at')
    )
    log = sent_logs.first()
    if not log:
        return False

    client = _get_unipile_client()
    if client is None:
        return False

    context = f'enrollment {enrollment.id}'
    started_at = _enrollment_outreach_started_at(enrollment)

    known_ids = set(
        LinkedInMessageHistory.objects.filter(
            enrollment=enrollment,
            direction=LinkedInMessageDirection.INBOUND,
        )
        .exclude(unipile_message_id='')
        .values_list('unipile_message_id', flat=True)
    )

    try:
        chat_log = sent_logs.exclude(unipile_chat_id='').first() or log
        chat_id = chat_log.unipile_chat_id
        if not chat_id:
            chat_id = _resolve_chat_id_from_provider(client, connection, enrollment)
            if chat_id:
                log.unipile_chat_id = chat_id
                log.save(update_fields=['unipile_chat_id'])

        if not chat_id:
            return False

        try:
            messages = client.list_messages(chat_id, limit=40)
        except UnipileError as chat_err:
            if not _is_chat_not_found_error(chat_err):
                raise
            logger.warning(
                'Stored Unipile chat %s no longer exists for %s — re-resolving',
                chat_id, context,
            )
            _forget_stale_chat_id(enrollment, chat_id)
            chat_id = _resolve_chat_id_from_provider(client, connection, enrollment)
            if not chat_id:
                logger.warning('No current Unipile chat found for %s — skipping reply check', context)
                return False
            log.unipile_chat_id = chat_id
            log.save(update_fields=['unipile_chat_id'])
            messages = client.list_messages(chat_id, limit=40)

        found = _find_replies_after(
            messages,
            started_at,
            context=context,
            exclude_message_ids=known_ids,
        )

        if found:
            reply_time = found[-1][1]
            if not log.replied_at:
                log.replied_at = found[0][1]
                log.save(update_fields=['replied_at'])
            for reply_msg, msg_time in found:
                _record_inbound_history(reply_msg, msg_time, log=log, connection=connection)
            mark_linkedin_enrollment_replied(enrollment, log, reply_time)
            return True

    except Exception as exc:
        if _is_account_not_found_error(exc):
            logger.warning(
                'LinkedIn account for connection %s not found at provider — '
                'skipping reply check for %s',
                connection.id, context,
            )
            return False
        logger.exception('Failed reply check for LinkedIn sequence enrollment %s', enrollment.id)

    return False


def process_linkedin_sequence_reply_checks(limit: int = 100, workspace_id=None) -> dict:
    if not _unipile_configured():
        logger.info('Skipping LinkedIn sequence reply checks — Unipile not configured')
        return {'checked': 0, 'stopped': 0, 'skipped': 'unipile_not_configured'}

    cutoff = timezone.now() - timedelta(days=_LINKEDIN_REPLY_CHECK_DAYS)
    qs = (
        LinkedInSequenceEnrollment.objects.filter(
            Q(status=LinkedInEnrollmentStatus.ACTIVE)
            | Q(last_sent_at__gte=cutoff)
            | Q(
                message_histories__direction=LinkedInMessageDirection.INBOUND,
                message_histories__timestamp__gte=cutoff,
            )
        )
        .exclude(status__in=_NO_REPLY_CHECK_STATUSES)
        .filter(send_logs__status=LinkedInSendLogStatus.SENT)
        .select_related('lead', 'sender_connection', 'sequence')
        .distinct()
    )
    if workspace_id:
        qs = qs.filter(sequence__workspace_id=workspace_id)
    qs = qs.order_by(F('last_sent_at').desc(nulls_last=True))[:limit]
    checked = 0
    stopped = 0
    for enrollment in qs:
        checked += 1
        if check_linkedin_enrollment_for_reply(enrollment):
            stopped += 1
    return {'checked': checked, 'stopped': stopped}
