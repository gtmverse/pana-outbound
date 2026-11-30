"""Legacy Pipedrive routes — thin aliases over PipedriveConnector."""

import logging

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services.credential_resolver import resolve_pipedrive_auth
from apps.integrations.services import connector_runtime, pipedrive_service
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
def pipedrive_connect(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/pipedrive/connect/"""
    redirect_uri = (request.data.get('redirect_uri') or '').strip()
    workspace_id = request.data.get('workspace_id')
    if not redirect_uri:
        return Response({'error': 'redirect_uri is required'}, status=status.HTTP_400_BAD_REQUEST)

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_start(
            'pipedrive',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Pipedrive connect failed')
        return Response({'error': 'Failed to build auth URL'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pipedrive_callback(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/pipedrive/callback/"""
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
            'pipedrive',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Pipedrive callback failed')
        return Response({'error': 'Token exchange failed'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pipedrive_status(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_pipedrive_auth(workspace.id)
    if auth is None:
        return Response({'connected': False})

    connection = auth.connection
    return Response(
        {
            'connected': True,
            'company_domain': auth.pipedrive_company_domain,
            'connected_at': connection.created_at,
            'expires_at': connection.expires_at,
        }
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pipedrive_disconnect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    deleted = connector_runtime.disconnect_workspace_legacy('pipedrive', workspace)
    return Response({'disconnected': bool(deleted)})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pipedrive_sync(request):
    from apps.events.models import Event

    workspace_id = request.data.get('workspace_id')
    event_id = request.data.get('event_id')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not event_id:
        return Response({'error': 'event_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    event = get_object_or_404(Event, id=event_id, workspace=workspace)

    try:
        result = pipedrive_service.sync_persons(workspace, event, request.user)
    except Exception:
        logger.exception('Pipedrive sync failed')
        return Response({'error': 'Sync failed'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    if 'error' in result:
        return Response(result, status=status.HTTP_400_BAD_REQUEST)

    return Response(result, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def pipedrive_webhook(request, workspace_id):
    """Legacy alias — prefer POST /api/v1/integrations/webhooks/pipedrive/{workspace_id}/"""
    from apps.integrations.api.platform import webhooks

    return webhooks.scoped_webhook(request, 'pipedrive', workspace_id)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pipedrive_register_webhook(request):
    workspace_id = request.data.get('workspace_id')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_pipedrive_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Pipedrive not connected'}, status=status.HTTP_400_BAD_REQUEST)

    from apps.integrations.services.webhook_url import build_scoped_webhook_url

    webhook_url = build_scoped_webhook_url('pipedrive', workspace_id, request)

    success, error = pipedrive_service.register_webhook(auth, webhook_url)
    if not success:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    return Response({'registered': True, 'webhook_url': webhook_url}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pipedrive_provision_fields(request):
    """Re-run event field provisioning for a connected Pipedrive workspace.

    Connect does this automatically, and a push heals a missing field at most
    once an hour; this endpoint re-runs it now (and reports what Pipedrive said)
    after fields were deleted or permissions were granted. Existing fields are
    reused, never duplicated.
    """
    from apps.integrations.api.crm_field_provisioning import provision_fields_response
    from apps.integrations.services import pipedrive_fields

    workspace, err = _get_workspace(request, request.data.get('workspace_id'))
    if err:
        return err

    return provision_fields_response(
        resolve_pipedrive_auth(workspace.id),
        label='Pipedrive',
        get_token=pipedrive_service.get_valid_access_token,
        provision=pipedrive_fields.provision,
        hint=(
            'Pipedrive did not let Pana read or create person fields. Make sure the Pipedrive app has the contact-fields:full (or admin) scope, then disconnect and reconnect Pipedrive.'
        ),
    )
