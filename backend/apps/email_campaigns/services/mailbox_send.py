"""Send campaign / customer emails via connected mailbox (OAuth or SMTP)."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date
from email.utils import make_msgid

from django.db.models import F
from django.utils import timezone

from apps.email_campaigns.models import (
    MailboxAuthType,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
)
from apps.email_campaigns.services.gmail_adapter import (
    build_mime_message,
    get_gmail_message_meta,
    send_gmail_message,
)
from apps.email_campaigns.services.outlook_adapter import send_outlook_message
from apps.email_campaigns.services.smtp_adapter import (
    SmtpValidationError,
    build_smtp_message,
    send_smtp_message,
    settings_from_connection,
)
from apps.email_campaigns.services.token_refresh import ensure_valid_access_token

logger = logging.getLogger(__name__)


@dataclass
class SendResult:
    success: bool
    provider_message_id: str = ''
    provider_thread_id: str = ''
    mime_message_id: str = ''
    error: str = ''


def _reset_daily_counter_if_needed(connection: MailboxConnection) -> None:
    today = date.today()
    if connection.daily_send_reset_at != today:
        connection.daily_send_count = 0
        connection.daily_send_reset_at = today
        connection.save(update_fields=['daily_send_count', 'daily_send_reset_at', 'updated_at'])


# Answers to someone who already replied may go past the daily limit (which is
# meant for outreach), up to this multiple of it, so a busy outreach day never
# leaves an interested prospect waiting. They still count toward the total.
CONVERSATION_LIMIT_MULTIPLIER = 2


def check_send_limit(connection: MailboxConnection, *, conversation: bool = False) -> str | None:
    _reset_daily_counter_if_needed(connection)
    if connection.paused_reason:
        return f'Mailbox paused: {connection.paused_reason}'
    limit = connection.effective_daily_limit
    if conversation:
        ceiling = limit * CONVERSATION_LIMIT_MULTIPLIER
        if connection.daily_send_count >= ceiling:
            return f'Daily send limit for replies ({ceiling}) reached for this mailbox'
        return None
    if connection.daily_send_count >= limit:
        return f'Daily send limit ({limit}) reached for this mailbox'
    return None


def increment_send_count(connection: MailboxConnection) -> None:
    _reset_daily_counter_if_needed(connection)
    MailboxConnection.objects.filter(pk=connection.pk).update(
        daily_send_count=F('daily_send_count') + 1,
        updated_at=timezone.now(),
    )


def _mark_connection_error(connection: MailboxConnection, error: str) -> None:
    connection.last_error = (error or '')[:2000]
    if connection.status == MailboxConnectionStatus.CONNECTED:
        connection.status = MailboxConnectionStatus.ERROR
    connection.save(update_fields=['last_error', 'status', 'updated_at'])


def _clear_connection_error(connection: MailboxConnection) -> None:
    if connection.last_error or connection.status == MailboxConnectionStatus.ERROR:
        connection.last_error = ''
        if connection.status == MailboxConnectionStatus.ERROR:
            connection.status = MailboxConnectionStatus.CONNECTED
        connection.save(update_fields=['last_error', 'status', 'updated_at'])


def send_via_mailbox(
    connection: MailboxConnection,
    *,
    to: str,
    subject: str,
    html: str,
    text: str | None = None,
    extra_headers: dict | None = None,
    conversation: bool = False,
) -> SendResult:
    """Send one email. `conversation`: an answer to someone who replied (see
    CONVERSATION_LIMIT_MULTIPLIER)."""
    if connection.status not in (
        MailboxConnectionStatus.CONNECTED,
        MailboxConnectionStatus.ERROR,
    ):
        return SendResult(success=False, error='Mailbox is not connected')

    limit_error = check_send_limit(connection, conversation=conversation)
    if limit_error:
        return SendResult(success=False, error=limit_error)

    try:
        if (
            connection.auth_type == MailboxAuthType.SMTP
            or connection.provider == MailboxProvider.SMTP
        ):
            smtp_settings = settings_from_connection(connection)
            message = build_smtp_message(
                from_email=smtp_settings.from_email,
                from_name=smtp_settings.display_name or connection.display_name,
                to_email=to,
                subject=subject,
                html=html,
                text=text,
                extra_headers=extra_headers,
            )
            mime_id = make_msgid(
                domain=(smtp_settings.from_email.split('@')[-1] or 'pana.space')
            )
            if 'Message-ID' not in message:
                message['Message-ID'] = mime_id
            else:
                mime_id = message['Message-ID']
            send_smtp_message(smtp_settings, message)
            increment_send_count(connection)
            _clear_connection_error(connection)
            return SendResult(
                success=True,
                provider_message_id=mime_id,
                provider_thread_id='',
                mime_message_id=mime_id,
            )

        access_token = ensure_valid_access_token(connection)
        if connection.provider == MailboxProvider.GMAIL:
            raw, mime_id = build_mime_message(
                from_email=connection.email_address,
                from_name=connection.display_name,
                to_email=to,
                subject=subject,
                html=html,
                text=text,
                extra_headers=extra_headers,
            )
            message_id = send_gmail_message(access_token, raw)
            meta = {}
            try:
                meta = get_gmail_message_meta(access_token, message_id)
            except Exception:
                logger.exception('Failed to fetch Gmail message meta for %s', message_id)
            increment_send_count(connection)
            _clear_connection_error(connection)
            return SendResult(
                success=True,
                provider_message_id=message_id,
                provider_thread_id=meta.get('thread_id', ''),
                mime_message_id=meta.get('mime_message_id') or mime_id,
            )

        if connection.provider == MailboxProvider.OUTLOOK:
            result = send_outlook_message(
                access_token,
                to_email=to,
                subject=subject,
                html=html,
                text=text,
                extra_headers=extra_headers,
            )
            increment_send_count(connection)
            _clear_connection_error(connection)
            return SendResult(
                success=True,
                provider_message_id=result.get('provider_message_id', ''),
                provider_thread_id=result.get('provider_thread_id', ''),
                mime_message_id=result.get('mime_message_id', ''),
            )

        return SendResult(
            success=False,
            error=f'Unsupported provider: {connection.provider}',
        )
    except SmtpValidationError as exc:
        _mark_connection_error(connection, str(exc))
        return SendResult(success=False, error=str(exc))
    except Exception as exc:
        logger.exception('Mailbox send failed for %s -> %s', connection.email_address, to)
        _mark_connection_error(connection, str(exc))
        return SendResult(success=False, error=str(exc))
