"""
Single entry point for emitting notification events.
Views and services call emit_notification_event(); the rest is async.
"""
import logging

from django.db import IntegrityError, transaction

from apps.notifications.models import NotificationEvent

logger = logging.getLogger(__name__)


def emit_notification_event(
    workspace_id,
    event_type: str,
    payload: dict,
    *,
    idempotency_key: str = '',
):
    """
    Persist a NotificationEvent and dispatch the Celery task to process it.
    Safe to call inside request/response cycle — the heavy work is async.

    With idempotency_key, the event is created at most once per workspace and
    key, whatever channels its recipients have on; a repeat returns None.
    """
    key = (idempotency_key or '')[:300]
    if key and NotificationEvent.objects.filter(
        workspace_id=workspace_id, idempotency_key=key
    ).exists():
        return None

    try:
        with transaction.atomic():
            event = NotificationEvent.objects.create(
                workspace_id=workspace_id,
                event_type=event_type,
                payload=payload,
                idempotency_key=key,
                status='pending',
            )
    except IntegrityError:
        if key:
            logger.debug('Duplicate notification event skipped: %s', key)
            return None
        raise

    try:
        from apps.notifications.tasks import process_notification_event
        process_notification_event.delay(str(event.id))
    except Exception:
        logger.exception('Failed to dispatch notification Celery task for event %s', event.id)

    try:
        from apps.developers.tasks import dispatch_workspace_webhooks
        dispatch_workspace_webhooks.delay(workspace_id, event_type, payload)
    except Exception:
        logger.exception(
            'Failed to dispatch workspace webhooks for %s in workspace %s',
            event_type,
            workspace_id,
        )

    return event
