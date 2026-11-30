"""Send an in-app notification to the recipient's registered devices."""
import json
import logging
import threading

from django.conf import settings

from apps.notifications.models import UserDevice

logger = logging.getLogger(__name__)

_init_lock = threading.Lock()
_FCM_BATCH_SIZE = 500
_STALE_TOKEN_CODES = {'NOT_FOUND', 'UNREGISTERED', 'INVALID_ARGUMENT', 'SENDER_ID_MISMATCH'}
_STALE_TOKEN_ERRORS = {'UnregisteredError', 'SenderIdMismatchError'}


def firebase_configured() -> bool:
    return bool(
        (getattr(settings, 'FIREBASE_CREDENTIALS_JSON', '') or '').strip()
        or (getattr(settings, 'FIREBASE_CREDENTIALS_PATH', '') or '').strip()
    )


def ensure_firebase_app() -> bool:
    """Initialize the Firebase Admin app once. False when credentials are missing or invalid."""
    if not firebase_configured():
        return False

    import firebase_admin
    from firebase_admin import credentials

    if firebase_admin._apps:
        return True

    with _init_lock:
        if firebase_admin._apps:
            return True
        try:
            cred = _load_credentials(credentials)
            firebase_admin.initialize_app(cred)
        except Exception:
            logger.exception('Firebase Admin failed to initialize; push notifications skipped')
            return False
    return True


def _load_credentials(credentials):
    raw = (getattr(settings, 'FIREBASE_CREDENTIALS_JSON', '') or '').strip()
    if raw:
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError('FIREBASE_CREDENTIALS_JSON must be a JSON object')
        return credentials.Certificate(parsed)

    path = (getattr(settings, 'FIREBASE_CREDENTIALS_PATH', '') or '').strip()
    return credentials.Certificate(path)


def _fcm_send_each(messages):
    from firebase_admin import messaging

    built = [
        messaging.Message(
            token=item['token'],
            notification=messaging.Notification(title=item['title'], body=item['body']),
            data=item['data'],
        )
        for item in messages
    ]
    return messaging.send_each(built)


def push_notification(notification, *, title: str = '', body: str = '') -> None:
    """
    Deliver one notification to every device registered for its recipient.

    title / body override the notification's own title and description when
    the push copy differs from the in-app copy.
    """
    try:
        _send(notification, title=title, body=body)
    except Exception:
        logger.exception('Failed to push notification %s', notification.id)


def _send(notification, *, title: str = '', body: str = '') -> None:
    devices = list(
        UserDevice.objects.filter(user_id=notification.recipient_id)
        .order_by('created_at')
        .only('fcm_token', 'created_at')
    )
    if not devices or not ensure_firebase_app():
        return

    data = {
        'notification_id': str(notification.id),
        'workspace_id': str(notification.workspace_id),
        'category': notification.category or '',
        'verb': notification.verb or '',
        'target_url': notification.target_url or '',
        'target_type': notification.target_type or '',
        'target_id': str(notification.target_id) if notification.target_id else '',
    }
    body = (body or notification.description or notification.title or '')[:1000]
    title = (title or notification.title or 'Notification')[:200]

    stale = []
    for offset in range(0, len(devices), _FCM_BATCH_SIZE):
        batch = devices[offset:offset + _FCM_BATCH_SIZE]
        messages = [
            {'token': device.fcm_token, 'title': title, 'body': body, 'data': data}
            for device in batch
        ]
        response = _fcm_send_each(messages)
        for device, result in zip(batch, response.responses):
            if result.success:
                continue
            exc = result.exception
            code = str(getattr(exc, 'code', '') or '').upper()
            if code in _STALE_TOKEN_CODES or type(exc).__name__ in _STALE_TOKEN_ERRORS:
                stale.append(device.fcm_token)
                continue
            logger.warning(
                'FCM send failed for notification %s: %s',
                notification.id,
                exc,
            )

    if stale:
        deleted, _ = UserDevice.objects.filter(fcm_token__in=stale).delete()
        logger.info('Removed %s unregistered FCM token(s)', deleted)
