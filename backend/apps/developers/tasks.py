import logging
import secrets

from celery import shared_task

logger = logging.getLogger(__name__)


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=15,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=120,
)
def deliver_workspace_webhook(self, webhook_id: str, event_type: str, payload: dict):
    from apps.developers.models import WorkspaceWebhook
    from apps.developers.services.webhook_delivery import deliver_webhook_once

    try:
        webhook = WorkspaceWebhook.objects.get(id=webhook_id, is_active=True)
    except WorkspaceWebhook.DoesNotExist:
        logger.info('Webhook %s not found or inactive; skipping delivery.', webhook_id)
        return

    delivery = deliver_webhook_once(webhook, event_type, payload or {})
    if delivery.status != delivery.STATUS_SUCCESS:
        raise Exception(delivery.error_message or f'HTTP {delivery.response_status_code}')


@shared_task
def dispatch_workspace_webhooks(workspace_id, event_type: str, payload: dict):
    from apps.developers.services.webhook_delivery import webhooks_for_event

    hooks = webhooks_for_event(workspace_id, event_type)
    for webhook in hooks:
        try:
            deliver_workspace_webhook.delay(str(webhook.id), event_type, payload or {})
        except Exception:
            logger.exception(
                'Failed to queue webhook delivery webhook=%s event=%s',
                webhook.id,
                event_type,
            )


def generate_webhook_signing_secret() -> str:
    return secrets.token_urlsafe(32)
