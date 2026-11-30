"""Legacy HubSpot routes — thin aliases over HubSpotConnector."""

import logging
from datetime import datetime, timedelta, timezone as py_timezone

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services.credential_resolver import (
    get_active_connection,
    resolve_hubspot_auth,
    set_hubspot_default_sync_event,
)
from apps.integrations.services import connector_runtime, hubspot_service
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
def hubspot_connect(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/hubspot/connect/"""
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_start(
            'hubspot',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('HubSpot connect failed')
        return Response({'error': 'Failed to connect HubSpot'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def hubspot_callback(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/hubspot/callback/"""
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
            'hubspot',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': f'HubSpot token exchange failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('HubSpot callback failed')
        return Response({'error': 'Failed to connect HubSpot'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def hubspot_status(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_hubspot_auth(workspace.id)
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
def hubspot_disconnect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    connector_runtime.disconnect_workspace_legacy('hubspot', workspace)
    return Response({'connected': False, 'message': 'HubSpot disconnected'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def hubspot_sync(request):
    from apps.events.models import Event

    workspace_id = request.data.get('workspace_id')
    event_id = request.data.get('event_id')
    selected_ids = request.data.get('selected_ids') or request.data.get('selected_contact_ids')
    use_for_auto_sync = request.data.get('use_for_auto_sync', False)

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not event_id:
        return Response({'error': 'event_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    result = hubspot_service.sync_contacts_to_leads(
        workspace_id=str(workspace.id),
        event_id=event_id,
        user=request.user,
        selected_ids=selected_ids,
    )
    if use_for_auto_sync:
        try:
            event = Event.objects.get(id=event_id, workspace_id=workspace.id)
            connection = get_active_connection(workspace.id, 'hubspot')
            if connection:
                set_hubspot_default_sync_event(connection, event)
        except Event.DoesNotExist:
            pass
    return Response(result, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def hubspot_contacts(request):
    """
    GET /api/v1/integrations/hubspot/contacts/
    Legacy route for listing contacts with pagination and search.
    """
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    integration = resolve_hubspot_auth(workspace.id)
    if not integration:
        return Response({'contacts': [], 'has_more': False, 'next_cursor': None, 'page_size': 10})

    access_token, token_err = hubspot_service.get_valid_access_token(integration)
    if token_err or not access_token:
        return Response({'error': token_err or 'Access token error'}, status=status.HTTP_400_BAD_REQUEST)

    after = request.query_params.get('after')
    try:
        limit = min(int(request.query_params.get('limit', 10)), 100)
    except (ValueError, TypeError):
        limit = 10
    search = (request.query_params.get('search') or '').strip().lower()

    results, next_after, fetch_err = hubspot_service.fetch_contacts_page(
        access_token,
        limit=limit,
        after=after,
    )
    if fetch_err:
        return Response({'error': fetch_err}, status=status.HTTP_400_BAD_REQUEST)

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
    }, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def hubspot_meetings(request):
    workspace_id = request.query_params.get('workspace_id')
    start_s = request.query_params.get('start')
    end_s = request.query_params.get('end')
    sync_demo_bookings = request.query_params.get('sync_demo_bookings', 'true')
    do_sync = str(sync_demo_bookings).strip().lower() in ('1', 'true', 'yes')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    integration = resolve_hubspot_auth(workspace.id)
    if not integration:
        return Response({'connected': False, 'meetings': []}, status=status.HTTP_200_OK)

    def _parse_bound(raw, fallback):
        if not raw:
            return fallback
        dt = parse_datetime(raw)
        if dt is None:
            return None
        if timezone.is_naive(dt):
            dt = timezone.make_aware(dt, py_timezone.utc)
        return dt

    now = timezone.now()
    start_dt = _parse_bound(start_s, now - timedelta(days=62))
    end_dt = _parse_bound(end_s, now + timedelta(days=186))
    if start_dt is None or end_dt is None:
        return Response({'error': 'Invalid start or end datetime'}, status=status.HTTP_400_BAD_REQUEST)

    access_token, err = hubspot_service.get_valid_access_token(integration)
    if err:
        logger.warning('HubSpot meetings token error: %s', err)
        return Response(
            {
                'connected': True,
                'meetings': [],
                'error': (
                    'Could not load HubSpot meetings. '
                    'Reconnect HubSpot under Settings → Integrations to grant meetings access.'
                ),
            },
            status=status.HTTP_200_OK,
        )

    rows, err = hubspot_service.fetch_all_hubspot_meeting_rows(access_token, start_dt, end_dt)
    if err:
        logger.warning('HubSpot meetings fetch failed: %s', err)
        return Response(
            {
                'connected': True,
                'meetings': [],
                'error': (
                    'Could not load HubSpot meetings. '
                    'Reconnect HubSpot under Settings → Integrations to grant meetings access.'
                ),
            },
            status=status.HTTP_200_OK,
        )

    portal = (integration.hubspot_portal_id or '').strip()
    meetings = hubspot_service.meeting_rows_to_calendar_items(rows, portal)
    sync_stats = None
    if do_sync:
        sync_stats = hubspot_service.sync_hubspot_meeting_rows_to_demo_bookings(
            integration, request.user, access_token, rows
        )

    payload = {'connected': True, 'meetings': meetings}
    if sync_stats is not None:
        payload['demo_booking_sync'] = sync_stats
    return Response(payload, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def hubspot_meeting_links(request):
    """List HubSpot Meetings scheduling pages (booking templates), not CRM meetings."""
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    integration = resolve_hubspot_auth(workspace.id)
    if not integration:
        return Response({'connected': False, 'meeting_links': []}, status=status.HTTP_200_OK)

    access_token, err = hubspot_service.get_valid_access_token(integration)
    if err:
        logger.warning('HubSpot meeting-links token error: %s', err)
        return Response(
            {
                'connected': True,
                'meeting_links': [],
                'error': hubspot_service.hubspot_reconnect_error(err),
            },
            status=status.HTTP_200_OK,
        )

    links, err = hubspot_service.fetch_all_hubspot_meeting_links(access_token)
    if err:
        logger.warning('HubSpot meeting-links fetch failed: %s', err)
        return Response(
            {
                'connected': True,
                'meeting_links': [],
                'error': err,
            },
            status=status.HTTP_200_OK,
        )

    return Response(
        {'connected': True, 'meeting_links': links or []},
        status=status.HTTP_200_OK,
    )


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def hubspot_available_times(request):
    """
    HubSpot scheduling-page availability for one local day.
    GET /api/v1/integrations/hubspot/available-times/
      ?workspace_id=&slug=&start_date=YYYY-MM-DD&timezone=America/New_York
    """
    workspace_id = request.query_params.get('workspace_id')
    slug = (request.query_params.get('slug') or '').strip()
    start_date_s = (request.query_params.get('start_date') or '').strip()
    timezone_name = (request.query_params.get('timezone') or '').strip() or 'UTC'

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err
    if not slug or not start_date_s:
        return Response(
            {'error': 'slug and start_date are required'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        start_date = datetime.strptime(start_date_s, '%Y-%m-%d').date()
    except ValueError:
        return Response({'error': 'start_date must be YYYY-MM-DD'}, status=status.HTTP_400_BAD_REQUEST)

    integration = resolve_hubspot_auth(workspace.id)
    if not integration:
        return Response({'connected': False, 'slots': [], 'durations': []}, status=status.HTTP_200_OK)

    access_token, err = hubspot_service.get_valid_access_token(integration)
    if err:
        logger.warning('HubSpot available-times token error: %s', err)
        return Response(
            {
                'connected': True,
                'slots': [],
                'durations': [],
                'error': hubspot_service.hubspot_reconnect_error(err),
            },
            status=status.HTTP_200_OK,
        )

    month_offset = hubspot_service.month_offset_for_date(start_date)
    payload, fetch_err = hubspot_service.fetch_hubspot_meeting_availability(
        access_token, slug, timezone_name, month_offset=month_offset
    )
    if fetch_err:
        logger.warning('HubSpot available-times fetch failed: %s', fetch_err)
        return Response(
            {
                'connected': True,
                'slots': [],
                'durations': [],
                'error': fetch_err,
            },
            status=status.HTTP_200_OK,
        )

    normalized = hubspot_service.normalize_hubspot_availability(
        payload, start_date=start_date, timezone_name=timezone_name
    )
    return Response(
        {
            'connected': True,
            'slug': slug,
            'offline': normalized.get('offline', False),
            'durations': normalized.get('durations') or [],
            'slots': normalized.get('slots') or [],
        },
        status=status.HTTP_200_OK,
    )


@api_view(['POST'])
@permission_classes([AllowAny])
def hubspot_webhook(request, workspace_id):
    """Legacy alias — prefer POST /api/v1/integrations/webhooks/hubspot/{workspace_id}/"""
    from apps.integrations.api.platform import webhooks

    return webhooks.scoped_webhook(request, 'hubspot', workspace_id)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def hubspot_provision_properties(request):
    """Re-run custom contact property provisioning for a connected workspace.

    Connect does this automatically; this endpoint re-runs it (and reports what
    HubSpot said) when properties were deleted or the original connect was made
    without the crm.schemas.contacts.write scope. Existing properties are
    checked first and reused, never duplicated.
    """
    from apps.integrations.services import hubspot_properties

    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_hubspot_auth(workspace.id)
    if auth is None:
        return Response({'error': 'HubSpot not connected'}, status=status.HTTP_400_BAD_REQUEST)

    access_token, token_err = hubspot_service.get_valid_access_token(auth)
    if token_err or not access_token:
        return Response(
            {'error': token_err or 'Could not get HubSpot access token'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    result = hubspot_properties.provision_for_connection(auth.connection, access_token)
    payload = hubspot_properties.provision_response(result)
    if payload.get('hint'):
        return Response(payload, status=status.HTTP_400_BAD_REQUEST)
    return Response(payload, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def hubspot_register_webhook(request):
    workspace_id = request.data.get('workspace_id')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_hubspot_auth(workspace.id)
    if auth is None:
        return Response({'error': 'HubSpot not connected'}, status=status.HTTP_400_BAD_REQUEST)

    from apps.integrations.services.webhook_url import build_scoped_webhook_url

    webhook_url = build_scoped_webhook_url('hubspot', workspace_id, request)

    success, error = hubspot_service.register_webhook(auth, webhook_url)
    if not success:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    return Response({'registered': True, 'webhook_url': webhook_url}, status=status.HTTP_200_OK)
