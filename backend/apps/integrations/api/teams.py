import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services.credential_resolver import resolve_teams_auth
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
def teams_connect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_start(
            'teams',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Teams connect failed')
        return Response({'error': 'Failed to connect Teams'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def teams_callback(request):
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
            'teams',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': f'Teams token exchange failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Teams callback failed')
        return Response({'error': 'Failed to connect Teams'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def teams_status(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_teams_auth(workspace.id)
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
def teams_disconnect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    connector_runtime.disconnect_workspace_legacy('teams', workspace)
    return Response({'connected': False, 'message': 'Teams disconnected'}, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def teams_teams(request):
    """List joined Teams for the connected workspace."""
    from apps.integrations.services import teams_service

    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_teams_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Teams not connected'}, status=status.HTTP_400_BAD_REQUEST)

    teams, error = teams_service.list_joined_teams(workspace.id)
    if error:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    result = [{'id': t.get('id'), 'name': t.get('displayName')} for t in teams if t.get('id')]
    return Response({'teams': result}, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def teams_channels(request, team_id):
    """List Teams channels for a specific team."""
    from apps.integrations.services import teams_service

    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_teams_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Teams not connected'}, status=status.HTTP_400_BAD_REQUEST)

    if not team_id:
        return Response({'error': 'team_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    channels, error = teams_service.list_channels(workspace.id, team_id)
    if error:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    result = [{'id': c.get('id'), 'name': c.get('displayName')} for c in channels if c.get('id')]
    return Response({'channels': result}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def teams_set_default_channel(request):
    """Set the default team and channel for Teams notifications."""
    workspace_id = request.data.get('workspace_id')
    team_id = request.data.get('team_id')
    channel_id = request.data.get('channel_id')
    team_name = request.data.get('team_name')
    channel_name = request.data.get('channel_name')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not team_id or not channel_id:
        return Response({'error': 'team_id and channel_id are required'}, status=status.HTTP_400_BAD_REQUEST)

    auth = resolve_teams_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Teams not connected'}, status=status.HTTP_400_BAD_REQUEST)

    conn = auth.connection
    config = dict(conn.config or {})
    config['default_team_id'] = team_id
    config['default_channel_id'] = channel_id
    if team_name:
        config['default_team_name'] = team_name
    if channel_name:
        config['default_channel_name'] = channel_name
        
    conn.config = config
    conn.save(update_fields=['config'])
    
    return Response({'status': 'ok'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def teams_test_notification(request):
    """Dummy endpoint to test sending a Teams notification via Adaptive Card."""
    from apps.integrations.services import teams_service

    workspace_id = request.data.get('workspace_id')
    channel_id = request.data.get('channel_id')
    team_id = request.data.get('team_id')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not channel_id or not team_id:
        return Response({'error': 'channel_id and team_id are required'}, status=status.HTTP_400_BAD_REQUEST)

    auth = resolve_teams_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Teams not connected'}, status=status.HTTP_400_BAD_REQUEST)

    adaptive_card = {
        "type": "AdaptiveCard",
        "version": "1.4",
        "body": [
            {
                "type": "TextBlock",
                "text": "Test notification from GTMverse",
                "weight": "bolder",
                "size": "medium"
            }
        ]
    }

    data, error = teams_service.send_message(workspace.id, team_id, channel_id, adaptive_card)
    if error:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    return Response({'sent': True, 'data': data}, status=status.HTTP_200_OK)
