from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
import logging

from apps.integrations.serializers.token_serializers import OAuthConnectSerializer
from apps.integrations.services.oauth_service import OAuthService
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.integrations.services import connector_runtime
from apps.integrations.providers.loader import has_native_connector

logger = logging.getLogger(__name__)


def _resolve_workspace(request, workspace_id):
    if not workspace_id:
        return None, Response(
            {'error': 'workspace_id is required'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not WorkspaceMembership.objects.filter(
        user=request.user, workspace_id=workspace_id, is_active=True
    ).exists():
        return None, Response(
            {'error': 'Invalid workspace or not a member'},
            status=status.HTTP_403_FORBIDDEN,
        )
    workspace = Workspace.objects.filter(id=workspace_id).first()
    if not workspace:
        return None, Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)
    return workspace, None


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def connect_microsoft_calendar(request):
    """
    Start the Microsoft Calendar OAuth2 flow — returns the authorization URL.
    POST /api/v1/integrations/microsoft-calendar/connect/
    Body: { "provider": "microsoft", "workspace_id": "<uuid>", "redirect_uri": "<url>" }
    """
    serializer = OAuthConnectSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    provider = OAuthService.normalize_provider(serializer.validated_data['provider'])
    if provider != 'microsoft':
        return Response(
            {'error': 'Only Microsoft Calendar is supported at this endpoint'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    workspace_id = serializer.validated_data.get('workspace_id')
    workspace, err = _resolve_workspace(request, workspace_id)
    if err:
        return err

    from apps.billing.entitlements.olai import olai_provider_gate_error

    plan_error = olai_provider_gate_error(workspace, 'microsoft-calendar')
    if plan_error is not None:
        return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)

    if not has_native_connector('microsoft-calendar'):
        return Response({'error': 'Microsoft Calendar connector not available'}, status=503)

    try:
        body = dict(serializer.validated_data)
        payload = connector_runtime.connect_oauth_start(
            'microsoft-calendar',
            workspace,
            request.user,
            body,
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Failed to generate Microsoft Calendar OAuth URL')
        return Response({'error': 'Failed to generate auth URL'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def microsoft_calendar_callback(request):
    """
    Complete the Microsoft Calendar OAuth2 flow — exchange code for tokens.
    POST /api/v1/integrations/microsoft-calendar/callback/
    Body: { "code": "<code>", "state": "<state>", "workspace_id": "<uuid>" }
    """
    provider = OAuthService.normalize_provider(request.data.get('provider', 'microsoft'))
    if provider != 'microsoft':
        return Response(
            {'error': 'Only Microsoft Calendar is supported at this endpoint'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    workspace_id = request.data.get('workspace_id')
    workspace, err = _resolve_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_complete(
            'microsoft-calendar',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': exc.args[0]}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Microsoft Calendar OAuth callback failed')
        return Response({'error': 'Failed to connect Microsoft Calendar'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def microsoft_calendar_status(request):
    """
    Get Microsoft Calendar connection status for the current user.
    GET /api/v1/integrations/microsoft-calendar/status/?workspace_id=<uuid>
    """
    from apps.integrations.services.credential_resolver import get_active_connection
    from apps.onboarding.models import CalendarConnection

    try:
        user = request.user
        workspace_id = request.query_params.get('workspace_id')

        if workspace_id:
            if not WorkspaceMembership.objects.filter(
                user=user, workspace_id=workspace_id, is_active=True
            ).exists():
                return Response(
                    {'error': 'Invalid workspace or not a member'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            connection = get_active_connection(workspace_id, 'microsoft-calendar', user=user)
            calendar_email = (connection.config or {}).get('calendar_email') if connection else None
            return Response(
                [
                    {
                        'provider': 'microsoft',
                        'is_connected': bool(connection),
                        'calendar_email': calendar_email or user.email,
                        'connected_at': connection.created_at.isoformat() if connection else None,
                    }
                ],
                status=status.HTTP_200_OK,
            )

        connections = CalendarConnection.objects.filter(user=user, provider='microsoft')
        status_data = []
        for connection in connections:
            status_data.append({
                'provider': connection.provider,
                'is_connected': connection.is_connected,
                'calendar_email': connection.calendar_email,
                'connected_at': connection.created_at.isoformat() if connection.created_at else None,
            })

        return Response(status_data, status=status.HTTP_200_OK)

    except Exception:
        logger.exception('Failed to fetch Microsoft Calendar status')
        return Response(
            {'error': 'Failed to fetch Microsoft Calendar status'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def disconnect_microsoft_calendar(request):
    """
    Disconnect Microsoft Calendar for the current user in this workspace.
    POST /api/v1/integrations/microsoft-calendar/disconnect/
    Body: { "workspace_id": "<uuid>" }
    """
    workspace_id = request.data.get('workspace_id')
    workspace, err = _resolve_workspace(request, workspace_id)
    if err:
        return err

    if not connector_runtime.disconnect_user('microsoft-calendar', workspace, request.user):
        return Response({'error': 'Microsoft Calendar not connected'}, status=status.HTTP_404_NOT_FOUND)

    return Response({'message': 'Microsoft Calendar disconnected for this workspace'})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_microsoft_demo_event(request):
    """
    Create a Microsoft Calendar event with a Teams meeting link for a demo booking.
    POST /api/v1/integrations/microsoft-calendar/create-demo-event/

    Body:
        workspace_id   (uuid, required)
        start_time     (ISO 8601 datetime, required)
        end_time       (ISO 8601 datetime, required)
        attendee_email (email, required)
        title          (str, optional — defaults to "Demo session")
        description    (str, optional)
        timezone       (str, optional — defaults to "UTC")
    """
    from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService
    from apps.leads.api.demo_bookings import _parse_iso_datetime

    workspace_id = request.data.get('workspace_id')
    workspace, err = _resolve_workspace(request, workspace_id)
    if err:
        return err

    required = ['start_time', 'end_time', 'attendee_email']
    for field in required:
        if not request.data.get(field):
            return Response(
                {'error': f'Missing required field: {field}'},
                status=status.HTTP_400_BAD_REQUEST,
            )

    start_dt = _parse_iso_datetime(request.data['start_time'])
    end_dt = _parse_iso_datetime(request.data['end_time'])
    if start_dt is None or end_dt is None:
        return Response(
            {'error': 'Invalid start_time/end_time. Use ISO 8601 datetime.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if end_dt <= start_dt:
        return Response(
            {'error': 'end_time must be after start_time'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    oauth_token = MicrosoftCalendarService.get_workspace_microsoft_token(workspace, request.user)
    if not oauth_token:
        return Response(
            {
                'error': (
                    'Microsoft Calendar is not connected for this workspace. '
                    'Connect it under Settings → Integrations.'
                )
            },
            status=status.HTTP_404_NOT_FOUND,
        )

    from apps.integrations.services.microsoft_calendar_service import (
        MicrosoftMailboxNotFoundError,
        MicrosoftTokenExpiredError,
        MicrosoftGraphError,
    )

    try:
        access_token = MicrosoftCalendarService.ensure_valid_token(oauth_token)
        title = (request.data.get('title') or '').strip() or 'Demo session'
        description = request.data.get('description') or ''
        tz_name = (request.data.get('timezone') or 'UTC').strip() or 'UTC'

        result = MicrosoftCalendarService.create_demo_event_with_teams(
            access_token=access_token,
            title=title,
            start_dt=start_dt,
            end_dt=end_dt,
            attendee_email=request.data['attendee_email'].strip(),
            description=description,
            timezone_name=tz_name,
        )
        result["calendar_event_id"] = result.get("microsoft_event_id")
        return Response(result, status=status.HTTP_201_CREATED)

    except MicrosoftMailboxNotFoundError as exc:
        logger.warning("Microsoft demo event: mailbox not found — %s", exc)
        return Response(
            {
                'error': str(exc),
                'type': 'MailboxNotFound',
                'help': (
                    'This Microsoft account requires an Exchange Online mailbox '
                    '(Microsoft 365 Business/Enterprise). '
                    'Personal @outlook.com accounts do not support Calendar API.'
                ),
            },
            status=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    except MicrosoftTokenExpiredError as exc:
        logger.warning("Microsoft demo event: token expired — %s", exc)
        return Response(
            {
                'error': 'Microsoft Calendar token expired. Please reconnect under Settings → Integrations.',
                'type': 'TokenExpired',
            },
            status=status.HTTP_401_UNAUTHORIZED,
        )

    except MicrosoftGraphError as exc:
        logger.error("Microsoft Graph API error creating demo event: %s", exc, exc_info=True)
        return Response(
            {
                'error': str(exc),
                'type': 'GraphAPIError',
                'graph_code': exc.graph_code,
            },
            status=status.HTTP_502_BAD_GATEWAY,
        )

    except Exception:
        logger.exception("Unexpected error creating Microsoft Calendar demo event")
        return Response(
            {'error': 'Failed to create Microsoft Calendar event. Check server logs for details.'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )