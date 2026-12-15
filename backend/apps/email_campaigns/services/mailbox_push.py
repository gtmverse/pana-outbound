"""
Mailbox push notifications for near-real-time reply detection.

Gmail: users.watch → Cloud Pub/Sub → our webhook → sync enrollments.
Outlook: Graph subscriptions → our webhook → sync enrollments.

OAuth scopes already on mailbox connect (gmail.readonly / Mail.Read) are enough.
No new user consent is required for existing connections that already have those scopes.

If GMAIL_PUBSUB_TOPIC / API_BASE_URL are unset, start_* no-ops and Celery polling
remains the sole detection path.
"""

from __future__ import annotations

import base64
import json
import logging
from datetime import datetime, timedelta, timezone as dt_timezone
from typing import Any

import requests
from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.email_campaigns.models import (
    EnrollmentStatus,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
    SendLogStatus,
    SequenceEnrollment,
)
from apps.email_campaigns.services.reply_detection import (
    COMPLETED_REPLY_CHECK_DAYS,
    check_enrollment_for_reply,
)
from apps.email_campaigns.services.token_refresh import (
    TransientProviderError,
    ensure_valid_access_token,
)

logger = logging.getLogger(__name__)

GMAIL_WATCH_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/watch'
GMAIL_STOP_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/stop'
GRAPH_SUBSCRIPTIONS_URL = 'https://graph.microsoft.com/v1.0/subscriptions'

# Gmail watch max ~7 days; renew a day early.
_GMAIL_RENEW_BEFORE = timedelta(hours=24)
# Graph mail subscriptions max ~4230 minutes (~2.9 days); renew a day early.
_OUTLOOK_SUB_MINUTES = 4200
_OUTLOOK_RENEW_BEFORE = timedelta(hours=24)

_CONFIG_PUSH_KEY = 'mailbox_push'


def _pubsub_topic() -> str:
    return (getattr(settings, 'GMAIL_PUBSUB_TOPIC', None) or '').strip()


def _webhook_base() -> str:
    return (getattr(settings, 'API_BASE_URL', None) or '').strip().rstrip('/')


def _webhook_secret() -> str:
    return (getattr(settings, 'MAILBOX_WEBHOOK_SECRET', None) or '').strip()


def _outlook_client_state() -> str:
    return (
        (getattr(settings, 'OUTLOOK_WEBHOOK_CLIENT_STATE', None) or '').strip()
        or _webhook_secret()
        or 'pana-mailbox-push'
    )


def webhook_url_for(provider: str) -> str:
    base = _webhook_base()
    if not base:
        return ''
    path = f'/api/v1/webhooks/mailbox/{provider}/'
    url = f'{base}{path}'
    secret = _webhook_secret()
    if secret:
        sep = '&' if '?' in url else '?'
        url = f'{url}{sep}token={secret}'
    return url


def verify_webhook_token(request_token: str | None) -> bool:
    expected = _webhook_secret()
    if not expected:
        return True
    return (request_token or '').strip() == expected


def _get_push_config(connection: MailboxConnection) -> dict:
    cfg = connection.config if isinstance(connection.config, dict) else {}
    push = cfg.get(_CONFIG_PUSH_KEY)
    return dict(push) if isinstance(push, dict) else {}


def _save_push_config(connection: MailboxConnection, push: dict) -> None:
    cfg = dict(connection.config) if isinstance(connection.config, dict) else {}
    cfg[_CONFIG_PUSH_KEY] = push
    connection.config = cfg
    connection.save(update_fields=['config', 'updated_at'])


def _parse_expiration(value) -> datetime | None:
    if value in (None, ''):
        return None
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, (int, float)):
        # Gmail returns expiration as unix ms string/number.
        seconds = float(value) / 1000.0 if float(value) > 1e12 else float(value)
        dt = datetime.fromtimestamp(seconds, tz=dt_timezone.utc)
    else:
        raw = str(value).strip()
        if raw.isdigit():
            seconds = float(raw) / 1000.0 if float(raw) > 1e12 else float(raw)
            dt = datetime.fromtimestamp(seconds, tz=dt_timezone.utc)
        else:
            dt = parse_datetime(raw.replace('Z', '+00:00'))
    if dt is None:
        return None
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, dt_timezone.utc)
    return dt


def start_mailbox_push(connection: MailboxConnection) -> dict[str, Any]:
    if connection.status != MailboxConnectionStatus.CONNECTED:
        return {'status': 'skipped', 'reason': 'not_connected'}
    if connection.provider == MailboxProvider.GMAIL:
        return start_gmail_watch(connection)
    if connection.provider == MailboxProvider.OUTLOOK:
        return start_outlook_subscription(connection)
    return {'status': 'skipped', 'reason': 'provider_unsupported'}


def stop_mailbox_push(connection: MailboxConnection) -> dict[str, Any]:
    if connection.provider == MailboxProvider.GMAIL:
        return stop_gmail_watch(connection)
    if connection.provider == MailboxProvider.OUTLOOK:
        return stop_outlook_subscription(connection)
    return {'status': 'skipped', 'reason': 'provider_unsupported'}


def start_gmail_watch(connection: MailboxConnection) -> dict[str, Any]:
    topic = _pubsub_topic()
    if not topic:
        logger.info(
            'Skipping Gmail watch for %s — GMAIL_PUBSUB_TOPIC not configured',
            connection.id,
        )
        return {'status': 'skipped', 'reason': 'gmail_pubsub_topic_unset'}

    try:
        access_token = ensure_valid_access_token(connection)
    except Exception as exc:
        logger.warning('Gmail watch token error for %s: %s', connection.id, exc)
        return {'status': 'error', 'reason': str(exc)}

    try:
        response = requests.post(
            GMAIL_WATCH_URL,
            headers={'Authorization': f'Bearer {access_token}'},
            json={
                'topicName': topic,
                'labelIds': ['INBOX'],
            },
            timeout=30,
        )
        if response.status_code == 401:
            return {'status': 'error', 'reason': 'gmail_unauthorized'}
        if response.status_code == 403:
            logger.error(
                'Gmail watch forbidden for %s — grant Pub/Sub publish to '
                'gmail-api-push@system.gserviceaccount.com on topic %s. Body: %s',
                connection.id,
                topic,
                response.text[:500],
            )
            return {'status': 'error', 'reason': 'gmail_watch_forbidden', 'detail': response.text[:300]}
        if not response.ok:
            logger.warning(
                'Gmail watch failed for %s: %s %s',
                connection.id,
                response.status_code,
                response.text[:300],
            )
            return {
                'status': 'error',
                'reason': 'gmail_watch_failed',
                'detail': response.text[:300],
            }

        data = response.json()
        push = _get_push_config(connection)
        push.update(
            {
                'provider': 'gmail',
                'history_id': str(data.get('historyId') or ''),
                'expiration': str(data.get('expiration') or ''),
                'topic': topic,
                'updated_at': timezone.now().isoformat(),
            }
        )
        _save_push_config(connection, push)
        return {'status': 'ok', 'history_id': push['history_id'], 'expiration': push['expiration']}
    except requests.RequestException as exc:
        logger.warning('Gmail watch request error for %s: %s', connection.id, exc)
        return {'status': 'error', 'reason': str(exc)}


def stop_gmail_watch(connection: MailboxConnection) -> dict[str, Any]:
    try:
        if connection.credentials:
            access_token = ensure_valid_access_token(connection)
            requests.post(
                GMAIL_STOP_URL,
                headers={'Authorization': f'Bearer {access_token}'},
                timeout=20,
            )
    except Exception as exc:
        logger.info('Gmail stop watch best-effort failed for %s: %s', connection.id, exc)

    push = _get_push_config(connection)
    if push:
        push['stopped_at'] = timezone.now().isoformat()
        push.pop('expiration', None)
        _save_push_config(connection, push)
    return {'status': 'ok'}


def start_outlook_subscription(connection: MailboxConnection) -> dict[str, Any]:
    notify_url = webhook_url_for('outlook')
    if not notify_url:
        logger.info(
            'Skipping Outlook subscription for %s — API_BASE_URL not configured',
            connection.id,
        )
        return {'status': 'skipped', 'reason': 'api_base_url_unset'}

    # Replace existing subscription if present.
    stop_outlook_subscription(connection)

    try:
        access_token = ensure_valid_access_token(connection)
    except Exception as exc:
        logger.warning('Outlook subscription token error for %s: %s', connection.id, exc)
        return {'status': 'error', 'reason': str(exc)}

    expires = timezone.now() + timedelta(minutes=_OUTLOOK_SUB_MINUTES)
    payload = {
        'changeType': 'created',
        'notificationUrl': notify_url,
        'resource': "me/mailFolders('Inbox')/messages",
        'expirationDateTime': expires.isoformat().replace('+00:00', 'Z'),
        'clientState': _outlook_client_state(),
    }
    try:
        response = requests.post(
            GRAPH_SUBSCRIPTIONS_URL,
            headers={
                'Authorization': f'Bearer {access_token}',
                'Content-Type': 'application/json',
            },
            json=payload,
            timeout=30,
        )
        if not response.ok:
            logger.warning(
                'Outlook subscription failed for %s: %s %s',
                connection.id,
                response.status_code,
                response.text[:400],
            )
            return {
                'status': 'error',
                'reason': 'outlook_subscribe_failed',
                'detail': response.text[:300],
            }
        data = response.json()
        push = {
            'provider': 'outlook',
            'subscription_id': data.get('id') or '',
            'expiration': data.get('expirationDateTime') or expires.isoformat(),
            'resource': data.get('resource') or payload['resource'],
            'updated_at': timezone.now().isoformat(),
        }
        _save_push_config(connection, push)
        return {
            'status': 'ok',
            'subscription_id': push['subscription_id'],
            'expiration': push['expiration'],
        }
    except requests.RequestException as exc:
        logger.warning('Outlook subscribe request error for %s: %s', connection.id, exc)
        return {'status': 'error', 'reason': str(exc)}


def stop_outlook_subscription(connection: MailboxConnection) -> dict[str, Any]:
    push = _get_push_config(connection)
    sub_id = (push.get('subscription_id') or '').strip()
    if sub_id and connection.credentials:
        try:
            access_token = ensure_valid_access_token(connection)
            requests.delete(
                f'{GRAPH_SUBSCRIPTIONS_URL}/{sub_id}',
                headers={'Authorization': f'Bearer {access_token}'},
                timeout=20,
            )
        except Exception as exc:
            logger.info(
                'Outlook delete subscription best-effort failed for %s: %s',
                connection.id,
                exc,
            )
    if push:
        push['stopped_at'] = timezone.now().isoformat()
        push.pop('subscription_id', None)
        push.pop('expiration', None)
        _save_push_config(connection, push)
    return {'status': 'ok'}


def renew_mailbox_push_if_needed(connection: MailboxConnection) -> dict[str, Any]:
    push = _get_push_config(connection)
    exp = _parse_expiration(push.get('expiration'))
    now = timezone.now()
    if connection.provider == MailboxProvider.GMAIL:
        if not _pubsub_topic():
            return {'status': 'skipped', 'reason': 'gmail_pubsub_topic_unset'}
        if exp and exp - now > _GMAIL_RENEW_BEFORE:
            return {'status': 'ok', 'reason': 'not_due'}
        return start_gmail_watch(connection)
    if connection.provider == MailboxProvider.OUTLOOK:
        if not _webhook_base():
            return {'status': 'skipped', 'reason': 'api_base_url_unset'}
        if exp and exp - now > _OUTLOOK_RENEW_BEFORE:
            return {'status': 'ok', 'reason': 'not_due'}
        return start_outlook_subscription(connection)
    return {'status': 'skipped', 'reason': 'provider_unsupported'}


def renew_all_mailbox_push(limit: int = 200) -> dict[str, Any]:
    qs = (
        MailboxConnection.objects.filter(
            status=MailboxConnectionStatus.CONNECTED,
            provider__in=[MailboxProvider.GMAIL, MailboxProvider.OUTLOOK],
        )
        .order_by('updated_at')[:limit]
    )
    renewed = 0
    skipped = 0
    errors = 0
    for connection in qs:
        result = renew_mailbox_push_if_needed(connection)
        status = result.get('status')
        if status == 'ok' and result.get('reason') != 'not_due':
            renewed += 1
        elif status == 'skipped' or result.get('reason') == 'not_due':
            skipped += 1
        else:
            errors += 1
    return {'renewed': renewed, 'skipped': skipped, 'errors': errors, 'checked': qs.count()}


def sync_mailbox_for_replies(connection: MailboxConnection, *, limit: int = 50) -> dict[str, Any]:
    """
    Run reply checks for enrollments that used this mailbox.

    Triggered by Gmail/Outlook push; polling remains as a global backup.
    """
    if connection.status != MailboxConnectionStatus.CONNECTED:
        return {'checked': 0, 'found': 0, 'skipped': 'not_connected'}

    cutoff = timezone.now() - timedelta(days=COMPLETED_REPLY_CHECK_DAYS)
    qs = (
        SequenceEnrollment.objects.filter(
            Q(sender_connection=connection)
            | Q(send_logs__mailbox_connection=connection),
        )
        .filter(
            Q(status=EnrollmentStatus.ACTIVE)
            | Q(
                status=EnrollmentStatus.COMPLETED,
                last_sent_at__gte=cutoff,
            )
            | Q(
                status=EnrollmentStatus.REPLIED,
                last_sent_at__gte=cutoff,
            )
            | Q(
                status=EnrollmentStatus.REPLIED,
                replies__received_at__gte=cutoff,
            )
        )
        .filter(send_logs__status=SendLogStatus.SENT)
        .select_related('lead', 'sender_connection', 'sequence')
        .distinct()
        .order_by('last_engagement_check_at', 'last_sent_at', 'id')[:limit]
    )

    checked = 0
    found = 0
    for enrollment in qs:
        checked += 1
        try:
            if check_enrollment_for_reply(enrollment):
                found += 1
        except TransientProviderError:
            logger.warning(
                'Transient error during push sync for enrollment %s',
                enrollment.id,
                exc_info=True,
            )
        except Exception:
            logger.exception(
                'Push sync reply check failed for enrollment %s',
                enrollment.id,
            )
        enrollment.last_engagement_check_at = timezone.now()
        enrollment.save(update_fields=['last_engagement_check_at'])

    push = _get_push_config(connection)
    push['last_sync_at'] = timezone.now().isoformat()
    push['last_sync_found'] = found
    _save_push_config(connection, push)
    return {'checked': checked, 'found': found}


def handle_gmail_pubsub_push(body: dict) -> dict[str, Any]:
    """
    Decode a Pub/Sub push envelope and sync the matching mailbox.

    Expected data: {"emailAddress": "...", "historyId": "123"}
    """
    message = body.get('message') or {}
    raw = message.get('data') or ''
    if not raw:
        return {'status': 'ignored', 'reason': 'empty_message'}

    try:
        decoded = base64.b64decode(raw).decode('utf-8')
        payload = json.loads(decoded)
    except (ValueError, json.JSONDecodeError) as exc:
        logger.warning('Invalid Gmail Pub/Sub payload: %s', exc)
        return {'status': 'ignored', 'reason': 'invalid_payload'}

    email_address = (payload.get('emailAddress') or '').strip().lower()
    history_id = str(payload.get('historyId') or '')
    if not email_address:
        return {'status': 'ignored', 'reason': 'missing_email'}

    connection = (
        MailboxConnection.objects.filter(
            provider=MailboxProvider.GMAIL,
            email_address=email_address,
            status=MailboxConnectionStatus.CONNECTED,
        )
        .order_by('-updated_at')
        .first()
    )
    if not connection:
        return {'status': 'ignored', 'reason': 'mailbox_not_found', 'email': email_address}

    push = _get_push_config(connection)
    push['history_id'] = history_id or push.get('history_id') or ''
    push['last_push_at'] = timezone.now().isoformat()
    _save_push_config(connection, push)

    result = sync_mailbox_for_replies(connection)
    return {'status': 'processed', 'connection_id': str(connection.id), **result}


def handle_outlook_notifications(body: dict) -> dict[str, Any]:
    """Process Graph change notifications for Inbox message creates."""
    expected_state = _outlook_client_state()
    items = body.get('value') or []
    if not items:
        return {'status': 'ignored', 'reason': 'empty'}

    processed = 0
    found_total = 0
    for item in items:
        client_state = (item.get('clientState') or '').strip()
        if expected_state and client_state != expected_state:
            logger.warning('Outlook notification clientState mismatch')
            continue
        sub_id = (item.get('subscriptionId') or '').strip()
        connection = None
        if sub_id:
            connection = (
                MailboxConnection.objects.filter(
                    provider=MailboxProvider.OUTLOOK,
                    status=MailboxConnectionStatus.CONNECTED,
                    config__mailbox_push__subscription_id=sub_id,
                )
                .order_by('-updated_at')
                .first()
            )
        if connection is None:
            # Fallback: cannot map subscription — skip
            logger.info('No mailbox for Outlook subscription %s', sub_id)
            continue

        push = _get_push_config(connection)
        push['last_push_at'] = timezone.now().isoformat()
        _save_push_config(connection, push)
        result = sync_mailbox_for_replies(connection)
        processed += 1
        found_total += int(result.get('found') or 0)

    return {
        'status': 'processed',
        'notifications': len(items),
        'mailboxes': processed,
        'found': found_total,
    }
