"""Enriched connection detail — metadata from Connection rows."""

from __future__ import annotations

from apps.integrations.models import Connection
from apps.integrations.providers.knowlarity.provider import KnowlarityConnector
from apps.integrations.services.credential_resolver import (
    KnowlarityConnectionAdapter,
    resolve_zoho_crm_auth,
)
from apps.integrations.services.webhook_url import build_scoped_webhook_url


def build_connection_metadata(connection: Connection, request) -> dict:
    builder = _METADATA_BUILDERS.get(connection.provider_key)
    if builder is None:
        return {}
    return builder(connection, request)


def _hubspot_metadata(connection: Connection, request) -> dict:
    payload: dict = {'connected': connection.status == 'connected'}
    event_id = (connection.config or {}).get('default_sync_event_id')
    event_name = (connection.config or {}).get('default_sync_event_name')

    if event_id:
        if not event_name:
            from apps.events.models import Event

            event = Event.objects.filter(id=event_id, workspace_id=connection.workspace_id).first()
            event_name = event.name if event else None
        payload['auto_sync_event'] = {'id': str(event_id), 'name': event_name or 'Event'}
    payload['webhook_url'] = build_scoped_webhook_url(
        'hubspot',
        connection.workspace_id,
        request,
    )
    return payload


def _pipedrive_metadata(connection: Connection, request) -> dict:
    config = connection.config or {}
    domain = config.get('pipedrive_company_domain') or config.get('company_domain') or ''
    expires = connection.expires_at
    return {
        'connected': True,
        'pipedrive_company_domain': domain,
        'company_domain': domain,
        'expires_at': expires.isoformat() if expires else None,
        'webhook_url': build_scoped_webhook_url(
            'pipedrive',
            connection.workspace_id,
            request,
        ),
    }


def _salesforce_metadata(connection: Connection, request) -> dict:
    config = connection.config or {}
    creds = connection.credentials or {}
    instance_url = creds.get('instance_url') or config.get('instance_url') or ''
    auto_sync = bool(config.get('auto_sync_configured') or config.get('outbound_messages_configured'))
    oauth_client_id = (creds.get('oauth_client_id') or '').strip()

    payload = {
        'connected': connection.status == 'connected',
        'instance_url': instance_url,
        'auto_sync_configured': auto_sync,
        'oauth_app_configured': bool(oauth_client_id),
        'oauth_client_id_hint': (
            f'…{oauth_client_id[-6:]}' if len(oauth_client_id) > 6 else ''
        ),
    }
    try:
        from apps.integrations.services.webhook_url import build_salesforce_webhook_url

        payload['webhook_url'] = build_salesforce_webhook_url(
            connection.workspace_id,
            request,
        )
    except ValueError:
        pass
    return payload


def _knowlarity_metadata(connection: Connection, request) -> dict:
    adapter = KnowlarityConnectionAdapter(connection)
    connector = KnowlarityConnector()
    webhook_url = connector.build_webhook_url(connection.workspace_id, request)
    last_event_at = adapter.last_event_at
    return {
        'connected': True,
        'knowlarity_number': adapter.knowlarity_number,
        'channel': adapter.channel,
        'notifications_registered': adapter.notifications_registered,
        'last_event_at': last_event_at.isoformat() if last_event_at else None,
        'webhook_url': webhook_url,
        'webhook_secret_configured': bool(adapter.webhook_secret),
        'form_id': str(adapter.form_id) if adapter.form_id else None,
        'call_status_custom_field': adapter.call_status_custom_field,
        'default_event_id': str(adapter.default_event_id) if adapter.default_event_id else None,
    }


def _zohocrm_metadata(connection: Connection, request) -> dict:
    auth = resolve_zoho_crm_auth(connection.workspace_id)

    if not auth:
        return {"connected": False}

    config = connection.config or {}

    payload = {
        "connected": True,
        "organization": auth.organization_name,
        "organization_id": auth.organization_id,
        "connected_user": auth.connected_user,
        "api_domain": auth.api_domain,
        "data_center": auth.data_center,
        "expires_at": connection.expires_at.isoformat() if connection.expires_at else None,
        "auto_sync_configured": auth.auto_sync_configured,
    }

    event = auth.default_sync_event
    if event:
        payload["default_sync_event"] = {
            "id": str(event.id),
            "name": event.name,
        }

    return payload


_METADATA_BUILDERS = {
    'hubspot': _hubspot_metadata,
    'pipedrive': _pipedrive_metadata,
    'salesforce': _salesforce_metadata,
    'knowlarity': _knowlarity_metadata,
    'zoho-crm': _zohocrm_metadata,
}
