"""Connection disconnect, detail, sync, and actions."""

import logging

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.integrations.api.platform import legacy_router, permissions
from apps.integrations.api.platform.connections import _serialize_connection
from apps.integrations.models import Connection, ConnectionStatus, SyncRun
from apps.integrations.providers.loader import has_native_connector
from apps.integrations.services import connection_service, connector_runtime
from apps.integrations.services.connection_actions_engine import run_connection_action
from apps.integrations.services.connection_metadata import build_connection_metadata
from apps.integrations.services.crm_sync.engine import (
    list_workspace_active_sync_runs,
    preview_crm_contact_sync,
)
from apps.integrations.services.crm_sync.registry import supports_crm_contact_sync
from apps.integrations.services.credential_resolver import is_per_user_provider
from apps.integrations.services.crm_sync.serialize import serialize_sync_run
from apps.integrations.services.sync_engine import supports_sync, sync_connection

logger = logging.getLogger(__name__)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def connection_by_id(request, connection_id):
    """
    GET /api/v1/integrations/connections/{connection_id}/ — detail + metadata
    PATCH /api/v1/integrations/connections/{connection_id}/ — settings
        Body: {"auto_push_leads": bool} (CRMs only)
    DELETE /api/v1/integrations/connections/{connection_id}/ — disconnect
    """
    connection = get_object_or_404(Connection, id=connection_id)

    if request.method == 'GET':
        denied = permissions.require_workspace_member(request, connection.workspace_id)
        if denied:
            return denied
        if (
            is_per_user_provider(connection.provider_key)
            and connection.created_by_id != request.user.id
        ):
            return Response({'error': 'Not found'}, status=404)
        payload = _serialize_connection(connection)
        payload['metadata'] = build_connection_metadata(connection, request)
        return Response(payload)

    denied = permissions.require_connection_access(request, connection)
    if denied:
        return denied
    if request.method == 'PATCH':
        return _update_connection_settings(request, connection)
    return _disconnect_connection(request, connection)


def _update_connection_settings(request, connection: Connection):
    from apps.integrations.services.crm_auto_push import (
        AUTO_PUSH_PROVIDERS,
        is_auto_push_enabled,
        set_auto_push_enabled,
    )

    data = request.data if isinstance(request.data, dict) else {}
    if 'auto_push_leads' not in data:
        return Response({'error': 'Nothing to update.'}, status=status.HTTP_400_BAD_REQUEST)
    if connection.provider_key not in AUTO_PUSH_PROVIDERS:
        return Response(
            {'error': 'This integration cannot push leads.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    value = data.get('auto_push_leads')
    if not isinstance(value, bool):
        return Response(
            {'error': 'auto_push_leads must be true or false.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    set_auto_push_enabled(connection, value)
    payload = _serialize_connection(connection)
    payload['auto_push_leads'] = is_auto_push_enabled(connection)
    return Response(payload)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def connection_action(request, connection_id, action):
    """
    POST /api/v1/integrations/connections/{connection_id}/actions/{action}/
    """
    connection = get_object_or_404(Connection, id=connection_id)
    denied = permissions.require_connection_access(request, connection)
    if denied:
        return denied
    return run_connection_action(connection, action, request)


def _disconnect_connection(request, connection: Connection):
    if connection.status == ConnectionStatus.DISCONNECTED:
        return Response({'disconnected': True, 'connection': _serialize_connection(connection)})

    if has_native_connector(connection.provider_key):
        try:
            connector_runtime.disconnect_via_connector(connection)
            connection_service.mark_disconnected(connection)
            connection.refresh_from_db()
            return Response({
                'disconnected': True,
                'connection': _serialize_connection(connection),
            })
        except Exception:
            logger.exception('Native disconnect failed for %s', connection.provider_key)

    response = legacy_router.delegate_disconnect(
        request,
        connection.workspace_id,
        connection.provider_key,
    )
    if response is None:
        connection_service.mark_disconnected(connection)
        return Response({'disconnected': True, 'connection': _serialize_connection(connection)})

    if response.status_code < 400:
        connection_service.mark_disconnected(connection)
        connection.refresh_from_db()
        payload = dict(response.data) if hasattr(response, 'data') else {}
        payload['connection'] = _serialize_connection(connection)
        return Response(payload, status=response.status_code)

    return response


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def connection_sync(request, connection_id):
    """
    POST /api/v1/integrations/connections/{connection_id}/sync/
    Body: provider-specific sync params (e.g. limit, use_for_auto_sync). Pass background=true to queue Celery.
    """
    connection = get_object_or_404(Connection, id=connection_id)
    denied = permissions.require_workspace_member(request, connection.workspace_id)
    if denied:
        return denied

    if connection.status != ConnectionStatus.CONNECTED:
        return Response({'error': 'Connection is not active'}, status=400)

    body = dict(request.data)
    run_in_background = bool(body.pop('background', False) or body.pop('async', False))

    if supports_sync(connection.provider_key):
        if run_in_background:
            if supports_crm_contact_sync(connection.provider_key):
                from apps.integrations.services.crm_sync.engine import start_crm_contact_sync

                try:
                    result = start_crm_contact_sync(
                        connection,
                        request.user,
                        body,
                        queue=True,
                    )
                    return Response(
                        {
                            'status': result.get('status', 'queued'),
                            'sync_run_id': result.get('id'),
                            'connection_id': str(connection.id),
                            'queue_position': result.get('queue_position'),
                            'message': result.get('message'),
                        },
                        status=status.HTTP_202_ACCEPTED,
                    )
                except ValueError as exc:
                    return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

            from apps.integrations.tasks import sync_connection_task

            sync_connection_task.delay(str(connection.id), str(request.user.id), body)
            return Response(
                {'status': 'queued', 'connection_id': str(connection.id)},
                status=status.HTTP_202_ACCEPTED,
            )
        try:
            result = sync_connection(connection, request.user, body)
            connection.refresh_from_db()
            payload = dict(result)
            payload['connection'] = _serialize_connection(connection)
            return Response(payload)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            logger.exception('Native sync failed for %s', connection.provider_key)
            return Response({'error': 'Sync failed'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    response = legacy_router.delegate_sync(
        request,
        connection.workspace_id,
        connection.provider_key,
    )
    if response is None:
        return Response(
            {'error': f'Sync not supported for {connection.provider_key}'},
            status=status.HTTP_501_NOT_IMPLEMENTED,
        )

    if response.status_code < 400:
        from django.utils import timezone

        connection.last_sync_at = timezone.now()
        connection.last_error = ''
        connection.save(update_fields=['last_sync_at', 'last_error', 'updated_at'])

    return response


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def sync_run_detail(request, sync_run_id):
    """GET /api/v1/integrations/sync-runs/{sync_run_id}/ — CRM sync job status."""
    sync_run = get_object_or_404(
        SyncRun.objects.select_related('connection'),
        id=sync_run_id,
    )
    denied = permissions.require_workspace_member(request, sync_run.workspace_id)
    if denied:
        return denied
    return Response(serialize_sync_run(sync_run))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def connection_sync_preview(request, connection_id):
    """GET /api/v1/integrations/connections/{id}/sync-preview/ — CRM contact counts."""
    connection = get_object_or_404(Connection, id=connection_id)
    denied = permissions.require_workspace_member(request, connection.workspace_id)
    if denied:
        return denied
    if connection.status != ConnectionStatus.CONNECTED:
        return Response({'error': 'Connection is not active'}, status=400)
    if not supports_crm_contact_sync(connection.provider_key):
        return Response(
            {'error': f'Sync preview not supported for {connection.provider_key}'},
            status=404,
        )
    try:
        return Response(preview_crm_contact_sync(connection))
    except ValueError as exc:
        return Response({'error': str(exc)}, status=400)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def connection_contacts(request, connection_id):
    """
    GET /api/v1/integrations/connections/{id}/contacts/
    Fetch paginated list of CRM contacts for popup selection.
    """
    connection = get_object_or_404(Connection, id=connection_id)
    denied = permissions.require_workspace_member(request, connection.workspace_id)
    if denied:
        return denied
    if connection.status != ConnectionStatus.CONNECTED:
        return Response({'error': 'Connection is not active'}, status=400)

    try:
        limit = min(int(request.query_params.get('limit', 10)), 100)
    except (ValueError, TypeError):
        limit = 10
    after = request.query_params.get('after')
    search = (request.query_params.get('search') or '').strip().lower()

    if connection.provider_key == 'hubspot':
        from apps.integrations.services import hubspot_service
        from apps.integrations.services.credential_resolver import resolve_hubspot_auth
        integration = resolve_hubspot_auth(connection.workspace_id)
        if not integration:
            return Response({'contacts': [], 'has_more': False, 'next_cursor': None, 'page_size': limit})
        access_token, err = hubspot_service.get_valid_access_token(integration)
        if err or not access_token:
            return Response({'error': err or 'Could not get HubSpot access token'}, status=400)

        results, next_after, fetch_err = hubspot_service.fetch_contacts_page(
            access_token,
            limit=limit,
            after=after,
        )
        if fetch_err:
            return Response({'error': fetch_err}, status=400)

        contacts = []
        for item in results:
            parsed = hubspot_service.contact_properties_to_lead_data(item)
            c_id = str(item.get('id') or '')
            if search:
                matched = (
                    search in (parsed.get('display_name') or '').lower()
                    or search in (parsed.get('email') or '').lower()
                    or search in (parsed.get('company') or '').lower()
                )
                if not matched:
                    continue
            contacts.append({
                'id': c_id,
                'first_name': parsed.get('first_name'),
                'last_name': parsed.get('last_name'),
                'display_name': parsed.get('display_name'),
                'email': parsed.get('email'),
                'company': parsed.get('company'),
                'job_title': parsed.get('job_title'),
                'phone': parsed.get('phone'),
            })

        return Response({
            'contacts': contacts,
            'next_cursor': next_after,
            'has_more': bool(next_after),
            'page_size': limit,
        })
    else:
        from apps.integrations.providers.loader import get_connector
        connector = get_connector(connection.provider_key)
        if connector and hasattr(connector, 'sync_adapter'):
            adapter = connector.sync_adapter()
            page = adapter.fetch_contacts_page(connection, cursor=after, limit=limit)
            if page.error:
                return Response({'error': page.error}, status=400)
            contacts = []
            for rec in page.records:
                c_id = str(getattr(rec, 'remote_id', '') or getattr(rec, 'id', ''))
                contacts.append({
                    'id': c_id,
                    'first_name': rec.first_name,
                    'last_name': rec.last_name,
                    'display_name': f"{rec.first_name} {rec.last_name}".strip() or rec.email,
                    'email': rec.email,
                    'company': rec.company,
                    'job_title': rec.job_title,
                    'phone': rec.phone,
                })
            return Response({
                'contacts': contacts,
                'next_cursor': page.next_cursor,
                'has_more': page.has_more,
                'page_size': limit,
            })
        return Response({'contacts': [], 'has_more': False, 'next_cursor': None, 'page_size': limit})

