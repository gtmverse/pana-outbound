"""Idempotency helpers for inbound integration webhooks."""

from __future__ import annotations

import hashlib
import logging
from typing import Any
from uuid import UUID

from apps.integrations.models.webhook_event import IntegrationWebhookEvent

logger = logging.getLogger(__name__)


def _workspace_str(workspace_id) -> str:
    if workspace_id is None:
        return ''
    return str(workspace_id)


def hubspot_dedupe_keys(workspace_id, payload: Any) -> list[tuple[str, str]]:
    events = payload if isinstance(payload, list) else [payload]
    keys: list[tuple[str, str]] = []
    for evt in events:
        if not isinstance(evt, dict):
            continue
        event_id = evt.get('eventId')
        if event_id is None:
            continue
        subscription = evt.get('subscriptionType') or evt.get('eventType') or 'unknown'
        keys.append(
            (
                f"hubspot:{_workspace_str(workspace_id)}:{event_id}",
                str(subscription),
            )
        )
    return keys


def pipedrive_dedupe_keys(workspace_id, payload: dict) -> list[tuple[str, str]]:
    """
    One key per change: Pipedrive repeats a delivery with the same meta, but
    every new change to a person carries a new timestamp / event id. Keying on
    the person alone would drop every edit after the first one.
    """
    meta = payload.get('meta') or {}
    action = meta.get('action') or 'unknown'
    version = meta.get('v') or meta.get('version') or ''
    person = payload.get('current') or payload.get('data') or {}
    person_id = person.get('id') or 'unknown'
    change = (
        meta.get('correlation_id')
        or meta.get('timestamp_micro')
        or meta.get('timestamp')
        or person.get('update_time')
        or hashlib.sha256(repr(sorted(payload.items())).encode()).hexdigest()[:32]
    )
    return [
        (
            f"pipedrive:{_workspace_str(workspace_id)}:{action}:{person_id}:{version}:{change}",
            str(action),
        )
    ]


def calendly_dedupe_keys(workspace_id, payload: dict) -> list[tuple[str, str]]:
    event_type = payload.get('event') or 'unknown'
    inner = payload.get('payload') or {}
    resource_uri = inner.get('uri') or inner.get('event') or ''
    if not resource_uri:
        raw = f"{event_type}:{inner!r}".encode()
        resource_uri = hashlib.sha256(raw).hexdigest()[:32]
    return [
        (
            f"calendly:{event_type}:{resource_uri}",
            str(event_type),
        )
    ]


def salesforce_dedupe_keys(workspace_id, payload: str) -> list[tuple[str, str]]:
    xml_body = payload if isinstance(payload, str) else str(payload or '')
    digest = hashlib.sha256(xml_body.encode('utf-8', errors='replace')).hexdigest()
    return [
        (
            f"salesforce:{_workspace_str(workspace_id)}:{digest}",
            'outbound_message',
        )
    ]


def knowlarity_dedupe_keys(workspace_id, payload: dict) -> list[tuple[str, str]]:
    call_id = (
        payload.get('call_id')
        or payload.get('uuid')
        or payload.get('id')
        or payload.get('session_id')
    )
    if not call_id:
        raw = str(sorted(payload.items())).encode()
        call_id = hashlib.sha256(raw).hexdigest()[:32]
    return [
        (
            f"knowlarity:{_workspace_str(workspace_id)}:{call_id}",
            str(payload.get('event') or payload.get('type') or 'call'),
        )
    ]


def zoho_crm_dedupe_keys(workspace_id, payload: Any) -> list[tuple[str, str]]:
    events = payload if isinstance(payload, list) else [payload]
    keys: list[tuple[str, str]] = []

    for evt in events:
        if not isinstance(evt, dict):
            continue

        module = str(evt.get('module') or ((evt.get('data') or {}).get('module') if isinstance(evt.get('data'), dict) else '') or 'contacts').lower()
        event_type = str(evt.get('event') or evt.get('type') or ((evt.get('data') or {}).get('type') if isinstance(evt.get('data'), dict) else '') or 'notification')

        ids: list[str] = []
        for item in evt.get('ids') or []:
            if item:
                ids.append(str(item))

        data = evt.get('data') or {}
        if isinstance(data, dict):
            for item in data.get('ids') or []:
                if item:
                    ids.append(str(item))
            if data.get('id'):
                ids.append(str(data.get('id')))

        if evt.get('id'):
            ids.append(str(evt.get('id')))

        ids = list(dict.fromkeys(ids))
        if not ids:
            raw = hashlib.sha256(repr(sorted(evt.items())).encode()).hexdigest()[:32]
            keys.append(
                (
                    f"zoho-crm:{_workspace_str(workspace_id)}:{module}:{event_type}:{raw}",
                    event_type,
                )
            )
            continue

        # Each notification carries its own server_time; a retried delivery
        # repeats it. Keying on the contact alone would drop every edit after
        # the first one.
        operation = str(evt.get('operation') or '')
        when = str(evt.get('server_time') or '') or hashlib.sha256(
            repr(sorted((k, v) for k, v in evt.items() if k != 'token')).encode()
        ).hexdigest()[:32]
        for crm_id in ids:
            keys.append(
                (
                    f"zoho-crm:{_workspace_str(workspace_id)}:{module}:{event_type}:{operation}:{when}:{crm_id}",
                    event_type,
                )
            )

    return keys


def extract_dedupe_keys(
    provider_key: str,
    workspace_id,
    payload: Any,
) -> list[tuple[str, str]]:
    if provider_key == 'hubspot':
        return hubspot_dedupe_keys(workspace_id, payload)
    if provider_key == 'pipedrive' and isinstance(payload, dict):
        return pipedrive_dedupe_keys(workspace_id, payload)
    if provider_key == 'calendly' and isinstance(payload, dict):
        return calendly_dedupe_keys(workspace_id, payload)
    if provider_key == 'salesforce':
        return salesforce_dedupe_keys(workspace_id, payload)
    if provider_key == 'knowlarity' and isinstance(payload, dict):
        return knowlarity_dedupe_keys(workspace_id, payload)
    if provider_key == 'zoho-crm':
        return zoho_crm_dedupe_keys(workspace_id, payload)
    if isinstance(payload, dict):
        digest = hashlib.sha256(repr(sorted(payload.items())).encode()).hexdigest()[:32]
        return [(f"{provider_key}:{_workspace_str(workspace_id)}:{digest}", 'unknown')]
    raw = hashlib.sha256(str(payload).encode()).hexdigest()[:32]
    return [(f"{provider_key}:{_workspace_str(workspace_id)}:{raw}", 'unknown')]


def claim_webhook_events(
    provider_key: str,
    workspace_id,
    payload: Any,
) -> tuple[list[tuple[str, str]], bool]:
    """
    Attempt to claim all dedupe keys for this delivery.
    Returns (claimed_keys, all_new). If any key already exists, returns ([], False).
    """
    keys = extract_dedupe_keys(provider_key, workspace_id, payload)
    if not keys:
        return [], True

    ws_uuid = None
    if workspace_id is not None:
        try:
            ws_uuid = UUID(str(workspace_id))
        except (ValueError, TypeError):
            ws_uuid = None

    for dedupe_key, event_type in keys:
        _, created = IntegrationWebhookEvent.objects.get_or_create(
            dedupe_key=dedupe_key,
            defaults={
                'provider_key': provider_key,
                'workspace_id': ws_uuid,
                'event_type': event_type,
            },
        )
        if not created:
            logger.info(
                'Duplicate %s webhook ignored (dedupe_key=%s)',
                provider_key,
                dedupe_key,
            )
            return [], False

    return keys, True


def release_webhook_events(claimed: list[tuple[str, str]]) -> None:
    if not claimed:
        return
    IntegrationWebhookEvent.objects.filter(
        dedupe_key__in=[key for key, _ in claimed],
    ).delete()


def filter_hubspot_events(payload: Any, workspace_id) -> Any:
    """Drop HubSpot events that were already processed (partial batch retry)."""
    if not isinstance(payload, list):
        return payload
    fresh = []
    for evt in payload:
        if not isinstance(evt, dict):
            continue
        keys = hubspot_dedupe_keys(workspace_id, evt)
        if not keys:
            fresh.append(evt)
            continue
        dedupe_key = keys[0][0]
        if IntegrationWebhookEvent.objects.filter(dedupe_key=dedupe_key).exists():
            continue
        fresh.append(evt)
    return fresh
