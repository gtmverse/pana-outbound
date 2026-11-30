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
def connect_calendar_view(request):
    """
    Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/google-calendar/connect/
    """
    serializer = OAuthConnectSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    provider = OAuthService.normalize_provider(serializer.validated_data['provider'])
    if provider != 'google':
        return Response(
            {'error': 'Only Google Calendar is supported at this time'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    workspace_id = serializer.validated_data.get('workspace_id')
    workspace, err = _resolve_workspace(request, workspace_id)
    if err:
        return err

    from apps.billing.entitlements.olai import olai_provider_gate_error

    plan_error = olai_provider_gate_error(workspace, 'google-calendar')
    if plan_error is not None:
        return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)

    if not has_native_connector('google-calendar'):
        return Response({'error': 'Google Calendar connector not available'}, status=503)

    try:
        body = dict(serializer.validated_data)
        payload = connector_runtime.connect_oauth_start(
            'google-calendar',
            workspace,
            request.user,
            body,
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Failed to generate calendar OAuth URL')
        return Response({'error': 'Failed to generate auth URL'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def calendar_callback(request):
    """Legacy alias — delegates to GoogleCalendarConnector."""
    provider = OAuthService.normalize_provider(request.data.get('provider', ''))
    if provider != 'google':
        return Response(
            {'error': 'Only Google Calendar is supported at this time'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    workspace_id = request.data.get('workspace_id')
    workspace, err = _resolve_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_complete(
            'google-calendar',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': exc.args[0]}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Calendar OAuth callback failed')
        return Response({'error': 'Failed to connect calendar'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def calendar_status(request):
    """
    Get calendar connection status for the current user.
    GET /api/v1/integrations/calendar/status/?workspace_id=<uuid>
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
            connection = get_active_connection(workspace_id, 'google-calendar', user=user)
            calendar_email = (connection.config or {}).get('calendar_email') if connection else None
            return Response(
                [
                    {
                        'provider': 'google',
                        'is_connected': bool(connection),
                        'calendar_email': calendar_email or user.email,
                        'connected_at': connection.created_at.isoformat() if connection else None,
                    }
                ],
                status=status.HTTP_200_OK,
            )

        connections = CalendarConnection.objects.filter(user=user)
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
        logger.exception('Failed to fetch calendar status')
        return Response(
            {'error': 'Failed to fetch calendar status'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def calendar_disconnect(request):
    """Legacy alias — disconnect Google Calendar for user in workspace."""
    workspace_id = request.data.get('workspace_id')
    workspace, err = _resolve_workspace(request, workspace_id)
    if err:
        return err

    if not connector_runtime.disconnect_user('google-calendar', workspace, request.user):
        return Response({'error': 'Google Calendar not connected'}, status=status.HTTP_404_NOT_FOUND)

    return Response({'message': 'Google Calendar disconnected for this workspace'})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_demo_event(request):
    """
    Create a Google Calendar event with a Google Meet link for a demo booking.
    POST /api/v1/integrations/calendar/create-demo-event/
    """
    from apps.integrations.services.calendar_service import (
        CalendarService,
        GoogleCalendarApiError,
    )
    from apps.leads.api.demo_bookings import _parse_iso_datetime

    workspace_id = request.data.get('workspace_id')
    workspace, err = _resolve_workspace(request, workspace_id)
    if err:
        return err

    if not CalendarService._google_oauth_configured():
        return Response(
            {
                'error': (
                    'Google OAuth is not configured on the server. '
                    'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the backend.'
                ),
                'code': 'google_oauth_not_configured',
            },
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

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

    oauth_token = CalendarService.get_workspace_google_token(workspace, request.user)
    if not oauth_token:
        return Response(
            {
                'error': (
                    'Google Calendar is not connected for this workspace. '
                    'Connect it under Settings → Integrations.'
                ),
                'code': 'google_calendar_not_connected',
            },
            status=status.HTTP_404_NOT_FOUND,
        )

    try:
        access_token = CalendarService.ensure_valid_token(oauth_token)
        title = (request.data.get('title') or '').strip() or 'Demo session'
        description = request.data.get('description') or ''
        tz_name = (request.data.get('timezone') or 'UTC').strip() or 'UTC'

        result = CalendarService.create_demo_event_with_meet(
            access_token=access_token,
            title=title,
            start_dt=start_dt,
            end_dt=end_dt,
            attendee_email=request.data['attendee_email'].strip(),
            description=description,
            timezone_name=tz_name,
        )
        return Response(result, status=status.HTTP_201_CREATED)
    except GoogleCalendarApiError as exc:
        logger.warning(
            'Google Calendar demo event API error: %s (status=%s)',
            exc,
            exc.status_code,
        )
        google_status = exc.status_code or 502
        if google_status in (401, 403):
            api_status = status.HTTP_401_UNAUTHORIZED
            code = 'google_calendar_reconnect_required'
            user_message = (
                'Google Calendar access expired or was revoked. '
                'Disconnect and reconnect Google Calendar under Settings → Integrations.'
            )
        elif google_status == 400:
            api_status = status.HTTP_400_BAD_REQUEST
            code = 'google_calendar_bad_request'
            user_message = str(exc)
        else:
            api_status = status.HTTP_502_BAD_GATEWAY
            code = 'google_calendar_api_error'
            user_message = str(exc)
        return Response(
            {
                'error': user_message,
                'code': code,
                'google_status': google_status,
            },
            status=api_status,
        )
    except Exception as exc:
        msg = str(exc)
        logger.exception('Failed to create demo calendar event')
        if 'refresh token is missing' in msg.lower():
            return Response(
                {
                    'error': msg,
                    'code': 'google_calendar_reconnect_required',
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )
        if 'GOOGLE_OAUTH_CLIENT' in msg or 'client_id' in msg.lower():
            return Response(
                {
                    'error': (
                        'Google OAuth credentials on the server are invalid or missing. '
                        'Check GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET on the backend.'
                    ),
                    'code': 'google_oauth_not_configured',
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(
            {'error': msg or 'Failed to create calendar event', 'code': 'google_calendar_error'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
