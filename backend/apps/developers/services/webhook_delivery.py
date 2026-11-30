import hashlib
import hmac
import json
import logging
from datetime import datetime, timezone as dt_timezone

import requests
from django.utils import timezone

from apps.developers.constants import WEBHOOK_EVENT_ALIASES, WEBHOOK_EVENT_TYPE_SET
from apps.developers.models import (
    WorkspaceWebhook,
    WorkspaceWebhookDelivery,
    WorkspaceWebhookEvent,
)

logger = logging.getLogger(__name__)


def subscription_keys_for_event(event_type: str) -> set[str]:
    keys = {event_type}
    keys.update(WEBHOOK_EVENT_ALIASES.get(event_type, []))
    return keys


def webhooks_for_event(workspace_id, event_type: str):
    keys = subscription_keys_for_event(event_type)
    if not keys:
        return WorkspaceWebhook.objects.none()
    webhook_ids = (
        WorkspaceWebhookEvent.objects.filter(
            webhook__workspace_id=workspace_id,
            webhook__is_active=True,
            event_type__in=keys,
        )
        .values_list('webhook_id', flat=True)
        .distinct()
    )
    return WorkspaceWebhook.objects.filter(id__in=webhook_ids, is_active=True)


def build_webhook_body(event_type: str, payload: dict) -> dict:
    return {
        'id': None,
        'type': event_type,
        'created_at': datetime.now(dt_timezone.utc).isoformat(),
        'data': payload or {},
    }


def sign_payload(secret: str, body_bytes: bytes) -> str:
    digest = hmac.new(
        secret.encode('utf-8'),
        body_bytes,
        hashlib.sha256,
    ).hexdigest()
    return f'sha256={digest}'


def deliver_webhook_once(webhook: WorkspaceWebhook, event_type: str, payload: dict):
    body = build_webhook_body(event_type, payload)

    delivery = WorkspaceWebhookDelivery.objects.create(
        webhook=webhook,
        event_type=event_type,
        payload=body,
        status=WorkspaceWebhookDelivery.STATUS_PENDING,
        attempt_count=1,
    )
    body['id'] = str(delivery.id)
    body_bytes = json.dumps(body, separators=(',', ':'), default=str).encode('utf-8')
    delivery.payload = body
    delivery.save(update_fields=['payload'])
    headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'Mathiverse-Webhooks/1.0',
        'X-Webhook-Event': event_type,
        'X-Webhook-Signature': sign_payload(webhook.signing_secret, body_bytes),
    }

    try:
        response = requests.post(
            webhook.target_url,
            data=body_bytes,
            headers=headers,
            timeout=10,
        )
        delivery.response_status_code = response.status_code
        if 200 <= response.status_code < 300:
            delivery.status = WorkspaceWebhookDelivery.STATUS_SUCCESS
            delivery.delivered_at = timezone.now()
            delivery.save(
                update_fields=[
                    'response_status_code',
                    'status',
                    'delivered_at',
                ],
            )
            return delivery
        delivery.status = WorkspaceWebhookDelivery.STATUS_FAILED
        delivery.error_message = (response.text or '')[:2000]
        delivery.delivered_at = timezone.now()
        delivery.save(
            update_fields=[
                'response_status_code',
                'status',
                'error_message',
                'delivered_at',
            ],
        )
        return delivery
    except requests.RequestException as exc:
        delivery.status = WorkspaceWebhookDelivery.STATUS_FAILED
        delivery.error_message = str(exc)[:2000]
        delivery.delivered_at = timezone.now()
        delivery.save(
            update_fields=['status', 'error_message', 'delivered_at'],
        )
        logger.warning(
            'Webhook delivery failed webhook=%s event=%s error=%s',
            webhook.id,
            event_type,
            exc,
        )
        return delivery


def validate_event_types(event_types: list[str]) -> list[str]:
    cleaned = []
    seen = set()
    for raw in event_types or []:
        code = (raw or '').strip()
        if not code or code in seen:
            continue
        if code not in WEBHOOK_EVENT_TYPE_SET:
            raise ValueError(f'Unknown event type: {code}')
        seen.add(code)
        cleaned.append(code)
    if not cleaned:
        raise ValueError('Must have at least one event.')
    return cleaned
