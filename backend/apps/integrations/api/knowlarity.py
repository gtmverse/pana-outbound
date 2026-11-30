import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.integrations.api.calendly import resolve_workspace_for_request
from apps.integrations.models import Connection, ConnectionStatus
from apps.integrations.providers.knowlarity.provider import KNOWLARITY_STREAM_URL, KnowlarityConnector
from apps.integrations.services import connector_runtime
from apps.integrations.services.credential_resolver import (
    KnowlarityConnectionAdapter,
    resolve_knowlarity_connection,
)
from apps.integrations.services.knowlarity_service import register_knowlarity_notifications
from apps.workspaces.models import WorkspaceMembership

logger = logging.getLogger(__name__)


def _require_knowlarity_admin(request, workspace):
    membership = WorkspaceMembership.objects.filter(
        workspace=workspace,
        user=request.user,
        is_active=True,
    ).first()
    if not membership or membership.role != 'admin':
        return Response(
            {'error': 'Only workspace admins can manage Knowlarity settings.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


@api_view(['POST'])
@permission_classes([])
def knowlarity_webhook(request, workspace_id):
    """
    Legacy alias — prefer POST /api/v1/integrations/webhooks/knowlarity/{workspace_id}/
    """
    from apps.integrations.api.platform import webhooks

    return webhooks.scoped_webhook(request, 'knowlarity', workspace_id)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def knowlarity_status(request):
    """GET /api/v1/integrations/knowlarity/status/?workspace_id="""
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response({'error': 'Invalid workspace or not a member'}, status=status.HTTP_403_FORBIDDEN)
    if not workspace:
        return Response({'connected': False})

    admin_err = _require_knowlarity_admin(request, workspace)
    if admin_err:
        return admin_err

    connection = Connection.objects.filter(
        workspace=workspace,
        provider_key='knowlarity',
        status=ConnectionStatus.CONNECTED,
    ).first()
    if not connection:
        return Response({'connected': False})

    adapter = KnowlarityConnectionAdapter(connection)
    connector = KnowlarityConnector()
    webhook_url = connector.build_webhook_url(workspace.id, request)
    last_event_at = adapter.last_event_at

    return Response({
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
        'stream_url': KNOWLARITY_STREAM_URL.format(sr_api_key='***'),
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def knowlarity_connect(request):
    """Legacy alias — delegates to KnowlarityConnector."""
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response({'error': 'Invalid workspace or not a member'}, status=status.HTTP_403_FORBIDDEN)
    if not workspace:
        return Response({'error': 'User has no workspace'}, status=status.HTTP_400_BAD_REQUEST)

    admin_err = _require_knowlarity_admin(request, workspace)
    if admin_err:
        return admin_err

    try:
        payload = connector_runtime.connect_api_key(
            'knowlarity',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Knowlarity connect failed')
        return Response({'error': 'Connect failed'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def knowlarity_disconnect(request):
    """Legacy alias — disconnect all Knowlarity numbers for workspace."""
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response({'error': 'Invalid workspace or not a member'}, status=status.HTTP_403_FORBIDDEN)
    if not workspace:
        return Response({'error': 'User has no workspace'}, status=status.HTTP_400_BAD_REQUEST)

    admin_err = _require_knowlarity_admin(request, workspace)
    if admin_err:
        return admin_err

    deleted = connector_runtime.disconnect_workspace_legacy('knowlarity', workspace)
    if not deleted:
        return Response({'error': 'Knowlarity integration not found'}, status=status.HTTP_404_NOT_FOUND)
    return Response({'message': 'Knowlarity disconnected'})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def knowlarity_register_notifications(request):
    """Re-register SR number for Knowlarity streaming notifications."""
    workspace, err = resolve_workspace_for_request(request)
    if err == 'forbidden':
        return Response({'error': 'Invalid workspace or not a member'}, status=status.HTTP_403_FORBIDDEN)
    if not workspace:
        return Response({'error': 'User has no workspace'}, status=status.HTTP_400_BAD_REQUEST)

    admin_err = _require_knowlarity_admin(request, workspace)
    if admin_err:
        return admin_err

    adapter = resolve_knowlarity_connection(workspace.id)
    if not adapter:
        return Response({'error': 'Knowlarity not connected'}, status=status.HTTP_404_NOT_FOUND)

    ok, msg = register_knowlarity_notifications(adapter)
    if ok:
        return Response({'message': 'Notifications registered', 'detail': msg})
    return Response({'error': msg}, status=status.HTTP_400_BAD_REQUEST)


def consume_stream_for_connection(connection: Connection, *, max_events: int | None = None):
    """Connect to Knowlarity SSE stream — used by management command."""
    import json

    import requests

    adapter = KnowlarityConnectionAdapter(connection)
    url = KNOWLARITY_STREAM_URL.format(sr_api_key=adapter.sr_api_key)
    processed = 0
    from apps.integrations.services.knowlarity_service import create_lead_from_call_end, is_call_end_event

    with requests.get(url, stream=True, timeout=300) as response:
        if response.status_code != 200:
            raise RuntimeError(f'Stream connection failed: HTTP {response.status_code} {response.text[:300]}')

        for line in response.iter_lines(decode_unicode=True):
            if not line:
                continue
            try:
                payload = json.loads(line)
            except json.JSONDecodeError:
                logger.debug('Knowlarity stream non-JSON line: %s', line[:200])
                continue

            if not is_call_end_event(payload):
                continue

            create_lead_from_call_end(adapter, payload)
            processed += 1
            if max_events is not None and processed >= max_events:
                break

    return processed
