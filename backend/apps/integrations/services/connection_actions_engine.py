"""Execute provider-specific connection actions (Phase 11)."""

from __future__ import annotations

import logging

from rest_framework.response import Response

from apps.integrations.models import Connection, ConnectionStatus
from apps.integrations.services.credential_resolver import (
    resolve_hubspot_auth,
    resolve_knowlarity_connection,
    resolve_pipedrive_auth,
    resolve_salesforce_auth,
    resolve_zoho_crm_auth,
)
from apps.integrations.services.webhook_url import (
    build_salesforce_webhook_url,
    build_scoped_webhook_url,
)

logger = logging.getLogger(__name__)

SUPPORTED_ACTIONS: dict[str, frozenset[str]] = {
    'hubspot': frozenset({'register-webhook'}),
    'pipedrive': frozenset({'register-webhook'}),
    'zoho-crm': frozenset({'register-webhook'}),
    'salesforce': frozenset({'setup-webhook'}),
    'knowlarity': frozenset({'register-notifications'}),
}


def supports_action(provider_key: str, action: str) -> bool:
    return action in SUPPORTED_ACTIONS.get(provider_key, frozenset())


def run_connection_action(connection: Connection, action: str, request) -> Response:
    if connection.status != ConnectionStatus.CONNECTED:
        return Response({'error': 'Connection is not active'}, status=400)

    if not supports_action(connection.provider_key, action):
        return Response(
            {'error': f'Action {action} is not supported for {connection.provider_key}'},
            status=404,
        )

    handler = _ACTION_HANDLERS.get((connection.provider_key, action))
    if handler is None:
        return Response({'error': 'Action handler not implemented'}, status=501)

    try:
        return handler(connection, request)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=400)
    except Exception:
        logger.exception(
            'Connection action %s failed for %s',
            action,
            connection.provider_key,
        )
        return Response({'error': 'Action failed'}, status=500)


def _hubspot_register_webhook(connection: Connection, request) -> Response:
    from apps.integrations.services import hubspot_service

    auth = resolve_hubspot_auth(connection.workspace_id)
    if auth is None:
        raise ValueError('HubSpot not connected')

    webhook_url = build_scoped_webhook_url(
        'hubspot',
        connection.workspace_id,
        request,
    )

    success, error = hubspot_service.register_webhook(auth, webhook_url)
    if not success:
        raise ValueError(error or 'Webhook registration failed')

    return Response({'registered': True, 'webhook_url': webhook_url})


def _hubspot_provision_properties(connection: Connection, request) -> Response:
    from apps.integrations.services import hubspot_properties, hubspot_service

    auth = resolve_hubspot_auth(connection.workspace_id)
    if auth is None:
        raise ValueError('HubSpot not connected')

    access_token, token_err = hubspot_service.get_valid_access_token(auth)
    if token_err or not access_token:
        raise ValueError(token_err or 'Could not get HubSpot access token')

    result = hubspot_properties.provision_for_connection(auth.connection, access_token)
    payload = hubspot_properties.provision_response(result)
    return Response(payload, status=400 if payload.get('hint') else 200)


def _pipedrive_register_webhook(connection: Connection, request) -> Response:
    from apps.integrations.services import pipedrive_service

    auth = resolve_pipedrive_auth(connection.workspace_id)
    if auth is None:
        raise ValueError('Pipedrive not connected')

    webhook_url = build_scoped_webhook_url(
        'pipedrive',
        connection.workspace_id,
        request,
    )

    success, error = pipedrive_service.register_webhook(auth, webhook_url)
    if not success:
        raise ValueError(error or 'Webhook registration failed')

    return Response({'registered': True, 'webhook_url': webhook_url})


def _zoho_crm_register_webhook(connection: Connection, request) -> Response:
    from apps.integrations.services import zohocrmservice

    auth = resolve_zoho_crm_auth(connection.workspace_id)
    if auth is None:
        raise ValueError('Zoho CRM not connected')

    webhook_url = build_scoped_webhook_url(
        'zoho-crm',
        connection.workspace_id,
        request,
    )

    success, error = zohocrmservice.register_webhook(auth, webhook_url)
    if not success:
        raise ValueError(error or 'Webhook registration failed')

    return Response({'registered': True, 'webhook_url': webhook_url})


def _salesforce_setup_webhook(connection: Connection, request) -> Response:
    from apps.integrations.services import salesforce_service

    auth = resolve_salesforce_auth(connection.workspace_id)
    if auth is None:
        raise ValueError('Salesforce not connected')

    webhook_url = build_salesforce_webhook_url(connection.workspace_id, request)
    ok, errs = salesforce_service.auto_setup_outbound_messages(auth, webhook_url)
    if ok:
        auth.outbound_messages_configured = True
        auth.save(update_fields=['outbound_messages_configured', 'updated_at'])
        return Response({'setup': True, 'webhook_url': webhook_url})

    return Response({'setup': False, 'errors': errs, 'webhook_url': webhook_url}, status=200)


def _knowlarity_register_notifications(connection: Connection, request) -> Response:
    from apps.integrations.services.knowlarity_service import register_knowlarity_notifications

    adapter = resolve_knowlarity_connection(
        connection.workspace_id,
        knowlarity_number=connection.external_account_id,
        connection=connection,
    )
    if not adapter:
        raise ValueError('Knowlarity not connected')

    ok, msg = register_knowlarity_notifications(adapter)
    if ok:
        return Response({'message': 'Notifications registered', 'detail': msg})
    raise ValueError(msg or 'Registration failed')


_ACTION_HANDLERS = {
    ('hubspot', 'register-webhook'): _hubspot_register_webhook,
    ('hubspot', 'provision-properties'): _hubspot_provision_properties,
    ('pipedrive', 'register-webhook'): _pipedrive_register_webhook,
    ('zoho-crm', 'register-webhook'): _zoho_crm_register_webhook,
    ('salesforce', 'setup-webhook'): _salesforce_setup_webhook,
    ('knowlarity', 'register-notifications'): _knowlarity_register_notifications,
}
