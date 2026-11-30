"""Unified connection sync — routes to provider services via Connection rows."""

from __future__ import annotations

import logging
from typing import Any, Callable

from django.utils import timezone

from apps.integrations.models import Connection, ConnectionStatus
from apps.integrations.services.crm_sync.registry import supports_crm_contact_sync
from apps.integrations.services.crm_sync.engine import start_crm_contact_sync

logger = logging.getLogger(__name__)


def _sync_calendly(connection: Connection, user, body: dict) -> dict:
    from apps.integrations.api.calendly import sync_calendly_bookings, sync_calendly_event_types
    from apps.integrations.services.credential_resolver import resolve_calendly_integration

    integration = resolve_calendly_integration(connection.workspace_id, user)
    if not integration:
        raise ValueError('Calendly is not connected')

    sync_count = sync_calendly_bookings(integration, connection.workspace)
    event_type_count = sync_calendly_event_types(integration, connection.workspace)
    if hasattr(integration, 'last_synced_at'):
        integration.last_synced_at = timezone.now()
        if hasattr(integration, 'save'):
            integration.save(update_fields=['last_synced_at', 'updated_at'])

    return {
        'message': (
            f'Synced {sync_count} bookings and {event_type_count} event types from Calendly'
        ),
        'count': sync_count,
        'event_type_count': event_type_count,
    }


def _sync_zoho_crm(connection: Connection, user, body: dict) -> dict:
    from apps.events.models import Event
    from apps.integrations.services import zohocrmservice

    event_id = (body.get('event_id') or '').strip()
    if not event_id:
        raise ValueError('event_id is required')

    event = Event.objects.filter(id=event_id, workspace_id=connection.workspace_id).first()
    if not event:
        raise ValueError('Event not found')

    limit = body.get('limit')
    try:
        limit_val = int(limit) if limit is not None else None
    except (ValueError, TypeError):
        limit_val = None

    use_for_auto_sync = bool(body.get('use_for_auto_sync'))

    result = zohocrmservice.sync_contacts_to_leads(
        workspace_id=str(connection.workspace_id),
        event_id=str(event.id),
        user=user,
        limit=limit_val,
    )

    if use_for_auto_sync:
        from apps.integrations.services.credential_resolver import set_zoho_crm_default_sync_event
        set_zoho_crm_default_sync_event(connection, event)

    return result


def _sync_attio(connection: Connection, user, body: dict) -> dict:
    from apps.events.models import Event
    from apps.integrations.services import attio_service
    from apps.integrations.services.credential_resolver import set_attio_default_sync_event

    event_id = (body.get('event_id') or '').strip()
    if not event_id:
        raise ValueError('event_id is required')

    event = Event.objects.filter(id=event_id, workspace_id=connection.workspace_id).first()
    if not event:
        raise ValueError('Event not found')

    use_for_auto_sync = bool(body.get('use_for_auto_sync'))
    limit = body.get('limit')
    result = attio_service.sync_contacts_to_leads(
        workspace_id=str(connection.workspace_id),
        event_id=str(event.id),
        user=user,
        limit_param=limit,
    )

    if use_for_auto_sync:
        set_attio_default_sync_event(connection, event)

    return result


def _sync_microsoft_dynamics_365(connection: Connection, user, body: dict) -> dict:
    from apps.events.models import Event
    from apps.integrations.services import microsoft_dynamics_365_service
    from apps.integrations.services.credential_resolver import set_microsoft_dynamics_365_default_sync_event

    event_id = (body.get('event_id') or '').strip()
    if not event_id:
        raise ValueError('event_id is required')

    event = Event.objects.filter(id=event_id, workspace_id=connection.workspace_id).first()
    if not event:
        raise ValueError('Event not found')

    use_for_auto_sync = bool(body.get('use_for_auto_sync'))
    limit = body.get('limit')
    result = microsoft_dynamics_365_service.sync_contacts_to_leads(
        workspace_id=str(connection.workspace_id),
        event_id=str(event.id),
        user=user,
        limit_param=limit,
    )

    if use_for_auto_sync:
        set_microsoft_dynamics_365_default_sync_event(connection, event)

    return result


SYNC_HANDLERS: dict[str, Callable[[Connection, Any, dict], dict]] = {
    'calendly': _sync_calendly,
    'zoho-crm': _sync_zoho_crm,
    'attio': _sync_attio,
    'microsoft-dynamics-365': _sync_microsoft_dynamics_365,
}


def supports_sync(provider_key: str) -> bool:
    return provider_key in SYNC_HANDLERS or supports_crm_contact_sync(provider_key)


def sync_connection(
    connection: Connection,
    user,
    body: dict | None = None,
    *,
    background: bool = False,
) -> dict:
    if connection.status != ConnectionStatus.CONNECTED:
        raise ValueError('Connection is not active')

    payload = dict(body or {})

    if supports_crm_contact_sync(connection.provider_key):
        result = start_crm_contact_sync(
            connection,
            user,
            payload,
            queue=background,
        )
        if not background and connection.status == ConnectionStatus.CONNECTED:
            connection.refresh_from_db()
        return result

    handler = SYNC_HANDLERS.get(connection.provider_key)
    if handler is None:
        raise ValueError(f'Sync not supported for {connection.provider_key}')

    result = handler(connection, user, payload)

    connection.last_sync_at = timezone.now()
    connection.last_error = ''
    connection.save(update_fields=['last_sync_at', 'last_error', 'updated_at'])

    return result
