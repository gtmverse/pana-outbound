"""Run connect / webhook / disconnect through native provider connectors."""

from __future__ import annotations

import json
import logging

from django.conf import settings
from django.http import HttpResponse
from rest_framework import status
from rest_framework.response import Response

from apps.integrations.models import Connection, ConnectionStatus
from apps.integrations.providers.loader import get_connector, has_native_connector
from apps.integrations.services.webhook_idempotency import (
    claim_webhook_events,
    release_webhook_events,
)

logger = logging.getLogger(__name__)


def connect_api_key(provider_key: str, workspace, user, body: dict, request) -> dict:
    connector = get_connector(provider_key)
    if connector is None or not hasattr(connector, 'connect'):
        raise ValueError(f'No API-key connector for {provider_key}')

    webhook_url = ''
    if hasattr(connector, 'build_webhook_url'):
        webhook_url = connector.build_webhook_url(workspace.id, request)

    return connector.connect(workspace, user, body, webhook_url=webhook_url)


def connect_oauth_start(provider_key: str, workspace, user, body: dict, request) -> dict:
    connector = get_connector(provider_key)
    if connector is None or not hasattr(connector, 'start_connect'):
        raise ValueError(f'No OAuth connector for {provider_key}')

    redirect_uri = (body.get('redirect_uri') or '').strip()
    app_domain = (body.get('app_domain') or '').strip() or None
    kwargs = {
        'redirect_uri': redirect_uri,
        'app_domain': app_domain,
        'request': request,
    }
    if provider_key == 'salesforce':
        kwargs['client_id'] = (body.get('client_id') or '').strip()
        kwargs['client_secret'] = (body.get('client_secret') or '').strip()
    if provider_key == 'microsoft-dynamics-365':
        kwargs['resource_url'] = (body.get('resource_url') or '').strip()
    return connector.start_connect(workspace, user, **kwargs)


def connect_oauth_complete(provider_key: str, workspace, user, body: dict) -> dict:
    connector = get_connector(provider_key)
    if connector is None or not hasattr(connector, 'complete_connect'):
        raise ValueError(f'No OAuth connector for {provider_key}')

    kwargs = {
        'code': (body.get('code') or '').strip(),
        'state': (body.get('state') or '').strip(),
        'redirect_uri': (body.get('redirect_uri') or '').strip() or None,
    }
    if provider_key == 'salesforce':
        kwargs['webhook_base_url'] = (body.get('webhook_base_url') or '').strip() or None
    if provider_key == 'microsoft-dynamics-365':
        kwargs['resource_url'] = (body.get('resource_url') or '').strip()

    return connector.complete_connect(workspace, user, **kwargs)


def disconnect_user(provider_key: str, workspace, user) -> bool:
    connector = get_connector(provider_key)
    if connector and hasattr(connector, 'disconnect_user'):
        return connector.disconnect_user(workspace, user)
    return False


def disconnect_via_connector(connection: Connection) -> None:
    connector = get_connector(connection.provider_key)
    if connector and hasattr(connector, 'disconnect'):
        connector.disconnect(connection)


def disconnect_workspace_legacy(provider_key: str, workspace) -> int | None:
    """Providers whose legacy disconnect clears the whole workspace."""
    connector = get_connector(provider_key)
    if connector and hasattr(connector, 'disconnect_workspace'):
        return connector.disconnect_workspace(workspace)
    return None


def _salesforce_soap_response(http_status: int) -> HttpResponse:
    from apps.integrations.services import salesforce_service

    return HttpResponse(salesforce_service._SOAP_ACK, content_type='text/xml', status=http_status)


def _duplicate_webhook_response(provider_key: str):
    if provider_key == 'salesforce':
        return _salesforce_soap_response(200)
    return Response({'status': 'ok', 'duplicate': True})


def _webhooks_async_enabled() -> bool:
    return bool(getattr(settings, 'INTEGRATIONS_ASYNC_WEBHOOKS', False))


def _parse_webhook_payload(provider_key: str, connector, request):
    if hasattr(connector, 'parse_webhook_payload'):
        return connector.parse_webhook_payload(request)

    body = request.body
    payload = json.loads(body) if body else request.data
    if not isinstance(payload, (dict, list)):
        raise ValueError('Expected JSON object or array')
    return payload


def _dispatch_webhook_processing(
    provider_key: str,
    workspace_id,
    connection: Connection | None,
    payload,
    request,
    connector,
    claimed: list[tuple[str, str]],
):
    if _webhooks_async_enabled():
        from apps.integrations.tasks import process_integration_webhook

        process_integration_webhook.delay(
            provider_key,
            str(workspace_id) if workspace_id is not None else None,
            connection.id if connection is not None else None,
            json.dumps(payload, default=str),
            [key for key, _ in claimed],
        )
        if provider_key == 'salesforce':
            return _salesforce_soap_response(200)
        return Response({'status': 'accepted'})

    try:
        if workspace_id is None and hasattr(connector, 'handle_global_webhook'):
            result = connector.handle_global_webhook(request)
        elif provider_key == 'salesforce':
            result = connector.handle_webhook(connection, payload, request=request)
        else:
            result = connector.handle_webhook(connection, payload)
    except Exception:
        release_webhook_events(claimed)
        raise

    return result


def handle_webhook_via_connector(provider_key: str, request, workspace_id):
    if not has_native_connector(provider_key):
        return None

    connector = get_connector(provider_key)
    if connector is None:
        return None

    try:
        payload = _parse_webhook_payload(provider_key, connector, request)
    except (json.JSONDecodeError, ValueError):
        if provider_key == 'salesforce':
            return _salesforce_soap_response(400)
        return Response({'error': 'Invalid payload'}, status=status.HTTP_400_BAD_REQUEST)

    connection = None
    if workspace_id is not None:
        if hasattr(connector, 'resolve_webhook_connection'):
            connection = connector.resolve_webhook_connection(workspace_id, payload)
        else:
            connection = Connection.objects.filter(
                workspace_id=workspace_id,
                provider_key=provider_key,
                status=ConnectionStatus.CONNECTED,
            ).first()

        if not connection:
            if provider_key == 'salesforce':
                return _salesforce_soap_response(404)
            return Response({'error': f'{provider_key} not configured'}, status=status.HTTP_404_NOT_FOUND)

        if not connector.verify_webhook(request, connection):
            if provider_key == 'salesforce':
                return _salesforce_soap_response(401)
            return Response({'error': 'Unauthorized'}, status=status.HTTP_401_UNAUTHORIZED)
    elif hasattr(connector, 'handle_global_webhook'):
        if hasattr(connector, 'verify_global_webhook'):
            if not connector.verify_global_webhook(request):
                return Response({'error': 'Unauthorized'}, status=status.HTTP_401_UNAUTHORIZED)
    else:
        return None

    claimed, all_new = claim_webhook_events(provider_key, workspace_id, payload)
    if not all_new:
        return _duplicate_webhook_response(provider_key)

    try:
        result = _dispatch_webhook_processing(
            provider_key,
            workspace_id,
            connection,
            payload,
            request,
            connector,
            claimed,
        )
    except Exception:
        logger.exception('%s webhook processing failed', provider_key)
        if provider_key == 'salesforce':
            return _salesforce_soap_response(200)
        return Response({'error': 'Webhook processing failed'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    if isinstance(result, HttpResponse):
        return result

    if isinstance(result, dict) and result.get('status_code') == 404:
        return Response({'error': result.get('error', 'Not found')}, status=404)

    if isinstance(result, Response):
        return result

    return Response({k: v for k, v in result.items() if k != 'status_code'})
