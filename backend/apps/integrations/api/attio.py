"""Attio routes — aliases over AttioConnector."""

import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services.credential_resolver import (
    get_active_connection,
    resolve_attio_auth,
    set_attio_default_sync_event,
)
from apps.integrations.services import connector_runtime, attio_service
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)


def _get_workspace(request, workspace_id):
    if not workspace_id:
        return None, Response({'error': 'workspace_id is required'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return None, Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)
    except (ValueError, TypeError):
        return None, Response({'error': 'Invalid workspace_id'}, status=status.HTTP_400_BAD_REQUEST)
    if not WorkspaceMembership.objects.filter(workspace=workspace, user=request.user).exists():
        return None, Response({'error': 'Not a member of this workspace'}, status=status.HTTP_403_FORBIDDEN)
    return workspace, None


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def attio_connect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_start(
            'attio',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Attio connect failed')
        return Response({'error': 'Failed to connect Attio'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def attio_callback(request):
    code = (request.data.get('code') or '').strip()
    state = (request.data.get('state') or '').strip()
    workspace_id = request.data.get('workspace_id')

    if not code or not state:
        return Response({'error': 'code and state are required'}, status=status.HTTP_400_BAD_REQUEST)

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_complete(
            'attio',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': f'Attio token exchange failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Attio callback failed')
        return Response({'error': 'Failed to connect Attio'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def attio_status(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_attio_auth(workspace.id)
    connected = auth is not None
    payload = {'connected': connected}
    if auth and auth.default_sync_event_id:
        event = auth.default_sync_event
        payload['auto_sync_event'] = {
            'id': str(auth.default_sync_event_id),
            'name': event.name if event else 'Event',
        }
    return Response(payload, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def attio_disconnect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    connector_runtime.disconnect_workspace_legacy('attio', workspace)
    return Response({'connected': False, 'message': 'Attio disconnected'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def attio_sync(request):
    from apps.events.models import Event

    workspace_id = request.data.get('workspace_id')
    event_id = request.data.get('event_id')
    use_for_auto_sync = request.data.get('use_for_auto_sync', False)

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not event_id:
        return Response({'error': 'event_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    limit = request.data.get('limit')
    result = attio_service.sync_contacts_to_leads(
        workspace_id=str(workspace.id),
        event_id=event_id,
        user=request.user,
        limit_param=limit,
    )
    if use_for_auto_sync:
        try:
            event = Event.objects.get(id=event_id, workspace_id=workspace.id)
            connection = get_active_connection(workspace.id, 'attio')
            if connection:
                set_attio_default_sync_event(connection, event)
        except Event.DoesNotExist:
            pass
    return Response(result, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def attio_webhook(request, workspace_id):
    from apps.integrations.api.platform import webhooks

    return webhooks.scoped_webhook(request, 'attio', workspace_id)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def attio_register_webhook(request):
    workspace_id = request.data.get('workspace_id')
    webhook_base_url = (request.data.get('webhook_base_url') or '').rstrip('/')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not webhook_base_url:
        return Response({'error': 'webhook_base_url is required'}, status=status.HTTP_400_BAD_REQUEST)

    auth = resolve_attio_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Attio not connected'}, status=status.HTTP_400_BAD_REQUEST)

    from apps.integrations.providers.attio.provider import AttioConnector

    connector = AttioConnector()
    webhook_url = connector.build_webhook_url(workspace_id, request)
    if webhook_base_url:
        webhook_url = f'{webhook_base_url}/api/v1/integrations/webhooks/attio/{workspace_id}/'

    success, error = attio_service.register_webhook(auth, webhook_url)
    if not success:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    return Response({'registered': True, 'webhook_url': webhook_url}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def attio_provision_attributes(request):
    """Re-run custom attribute provisioning for an already-connected workspace.

    Connect does this automatically; this endpoint re-runs it (and reports what
    Attio said) when attributes were deleted or the original connect was made
    without object_configuration:read-write. It also archives the attributes an
    earlier version of this integration created.
    """
    from apps.integrations.services import attio_attributes

    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_attio_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Attio not connected'}, status=status.HTTP_400_BAD_REQUEST)

    access_token, token_err = attio_service.get_valid_access_token(auth)
    if token_err or not access_token:
        return Response(
            {'error': token_err or 'Could not get Attio access token'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    result = attio_attributes.provision_for_connection(auth.connection, access_token)
    payload = {
        'created': result['created'],
        'reused': result['reused'],
        'archived': result['archived'],
        'errors': result['errors'],
        'attribute_slugs': result['slug_map'],
    }
    # Nothing created and nothing reused means every attribute create failed,
    # which is the scope problem below. Archive errors alone are not that.
    if result['errors'] and not result['created'] and not result['reused']:
        payload['hint'] = (
            'Attio rejected every attribute create. This usually means the connection '
            'was authorized without the object_configuration:read-write scope - '
            'disconnect and reconnect Attio, and make sure the Attio app grants '
            'read-write access to object configuration.'
        )
        return Response(payload, status=status.HTTP_400_BAD_REQUEST)
    return Response(payload, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def attio_stats(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_attio_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Attio not connected'}, status=status.HTTP_400_BAD_REQUEST)

    stats, err = attio_service.get_contact_stats(auth)
    if err:
        return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

    return Response(stats, status=status.HTTP_200_OK)

