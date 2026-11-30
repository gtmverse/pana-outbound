
import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services.credential_resolver import resolve_slack_auth
from apps.integrations.services import connector_runtime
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
def slack_connect(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/slack/connect/"""
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_start(
            'slack',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Slack connect failed')
        return Response({'error': 'Failed to connect Slack'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def slack_callback(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/slack/callback/"""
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
            'slack',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': f'Slack token exchange failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Slack callback failed')
        return Response({'error': 'Failed to connect Slack'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def slack_status(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_slack_auth(workspace.id)
    if auth is None:
        return Response({'connected': False}, status=status.HTTP_200_OK)

    connection = auth.connection
    return Response(
        {
            'connected': True,
            'connected_at': connection.created_at,
            'expires_at': connection.expires_at,
        },
        status=status.HTTP_200_OK,
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def slack_disconnect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    connector_runtime.disconnect_workspace_legacy('slack', workspace)
    return Response({'connected': False, 'message': 'Slack disconnected'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def slack_test_notification(request):
    """Dummy endpoint to test sending a Slack notification / activity log event."""
    from apps.integrations.services import slack_service

    workspace_id = request.data.get('workspace_id')
    channel = request.data.get('channel')
    message = request.data.get('message', 'Test notification from Pana Space')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not channel:
        return Response({'error': 'channel is required'}, status=status.HTTP_400_BAD_REQUEST)

    auth = resolve_slack_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Slack not connected'}, status=status.HTTP_400_BAD_REQUEST)

    data, error = slack_service.send_message(auth.access_token, channel, message)
    if error:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    return Response({'sent': True, 'ts': data.get('ts')}, status=status.HTTP_200_OK)

