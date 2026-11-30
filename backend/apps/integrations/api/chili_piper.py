"""Chili Piper endpoints beyond generic connect/disconnect.

Connect:    POST   /api/v1/{workspace_id}/integrations/chili-piper/connect/   (platform, admin)
Disconnect: DELETE /api/v1/integrations/connections/{connection_id}/          (platform, admin)
"""

import logging

from django.core.exceptions import ValidationError as DjangoValidationError
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.integrations.api.platform import permissions
from apps.integrations.models import ChiliPiperRouting, ConnectionStatus
from apps.integrations.services import chili_piper_service as service
from apps.integrations.services import chili_piper_settings as cp_settings
from apps.integrations.services.chili_piper_client import (
    ChiliPiperAuthError,
    ChiliPiperError,
    ChiliPiperPermissionError,
)
from apps.leads.models import Lead
from apps.leads.services.demo_booking_create import DemoBookingCreateError, resolve_workspace_event

logger = logging.getLogger(__name__)


def _status_payload(connection) -> dict:
    if connection is None:
        return {'connected': False, 'status': ConnectionStatus.DISCONNECTED}
    config = connection.config or {}
    return {
        'connected': connection.status == ConnectionStatus.CONNECTED,
        'connection_id': str(connection.id),
        'status': connection.status,
        'key_last4': config.get('key_last4', '') if connection.status != ConnectionStatus.DISCONNECTED else '',
        'connected_at': config.get('connected_at') or connection.created_at.isoformat(),
        'connected_by_id': str(connection.created_by_id) if connection.created_by_id else None,
        'last_verified_at': config.get('last_verified_at'),
        'last_error': connection.last_error or None,
        'routers_count': len(config.get('routers') or []),
        'catalog_errors': config.get('catalog_errors') or {},
    }


def _chili_error_response(exc: ChiliPiperError) -> Response:
    if isinstance(exc, ChiliPiperAuthError):
        return Response({'error': exc.message, 'code': 'invalid_api_key'}, status=status.HTTP_409_CONFLICT)
    if isinstance(exc, ChiliPiperPermissionError):
        return Response({'error': exc.message, 'code': 'missing_permission'}, status=status.HTTP_403_FORBIDDEN)
    if exc.status_code is not None and 400 <= exc.status_code < 500:
        return Response({'error': exc.message, 'code': exc.error_code or 'chili_piper_error'}, status=status.HTTP_400_BAD_REQUEST)
    return Response({'error': exc.message, 'code': 'chili_piper_unavailable'}, status=status.HTTP_502_BAD_GATEWAY)


def _not_connected(exc) -> Response:
    return Response({'error': str(exc), 'code': 'not_connected'}, status=status.HTTP_409_CONFLICT)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def chili_piper_status(request, workspace_id):
    """GET /api/v1/{workspace_id}/integrations/chili-piper/ — never includes the key."""
    denied = permissions.require_workspace_member(request, workspace_id)
    if denied:
        return denied
    return Response(_status_payload(service.get_connection(workspace_id)))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def chili_piper_routers(request, workspace_id):
    """GET .../chili-piper/routers/?refresh=1 — cached Concierge routers for a dropdown."""
    denied = permissions.require_workspace_member(request, workspace_id)
    if denied:
        return denied
    try:
        connection = service.get_active_connection(workspace_id)
    except service.ChiliPiperNotConnected as exc:
        return _not_connected(exc)

    warnings: list[str] = []
    if request.query_params.get('refresh') in ('1', 'true') or not connection.config.get('routers_fetched_at'):
        try:
            warnings = service.refresh_catalog(connection)
        except service.ChiliPiperNotConnected as exc:
            return _not_connected(exc)
        except ChiliPiperError as exc:
            return _chili_error_response(exc)

    config = connection.config or {}
    return Response({
        'routers': service.cached_routers(connection),
        'fetched_at': config.get('routers_fetched_at'),
        'default_router_slug': cp_settings.stored_settings(connection)['default_router_slug'] or None,
        'warnings': warnings,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def chili_piper_book(request, workspace_id):
    """
    POST .../chili-piper/book/
    {lead_id, router_slug, interval?: {starts_at, duration}, timezone?, form_overrides?: {}, assignee_user_id?}
    No interval → booking link for the lead. With interval → start times to confirm.
    assignee_user_id (from routers/{slug}/people/) books with that rep.
    """
    denied = permissions.require_workspace_member(request, workspace_id)
    if denied:
        return denied

    data = request.data
    lead_id = data.get('lead_id')
    router_slug = (data.get('router_slug') or '').strip()
    if not lead_id or not router_slug:
        return Response({'error': 'lead_id and router_slug are required'}, status=400)

    interval = None
    raw_interval = data.get('interval')
    if raw_interval:
        if not isinstance(raw_interval, dict) or not raw_interval.get('starts_at') or not raw_interval.get('duration'):
            return Response({'error': 'interval must be {starts_at, duration}'}, status=400)
        interval = {'startsAt': str(raw_interval['starts_at']), 'duration': str(raw_interval['duration'])}

    overrides = data.get('form_overrides') or {}
    if not isinstance(overrides, dict):
        return Response({'error': 'form_overrides must be an object'}, status=400)

    try:
        lead = Lead.objects.select_related('person').get(id=lead_id, workspace_id=workspace_id)
    except (Lead.DoesNotExist, ValueError, TypeError, DjangoValidationError):
        return Response({'error': 'Lead not found'}, status=404)

    try:
        connection = service.get_active_connection(workspace_id)
        routing = service.route_lead(
            connection=connection,
            lead=lead,
            user=request.user,
            router_slug=router_slug,
            interval=interval,
            form_overrides=overrides,
            timezone_name=(data.get('timezone') or '').strip(),
            assignee_user_id=str(data.get('assignee_user_id') or '').strip(),
        )
    except service.ChiliPiperNotConnected as exc:
        return _not_connected(exc)
    except service.ChiliPiperBookingError as exc:
        return Response({'error': exc.message, **exc.details}, status=exc.status_code)
    except ChiliPiperError as exc:
        return _chili_error_response(exc)

    return Response(_routing_payload(routing), status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def chili_piper_router_people(request, workspace_id, router_slug):
    """GET .../chili-piper/routers/{slug}/people/ — {people: [{user_id, name, bookable}], notes}."""
    denied = permissions.require_workspace_member(request, workspace_id)
    if denied:
        return denied
    try:
        connection = service.get_active_connection(workspace_id)
        return Response(service.router_people(connection, router_slug))
    except service.ChiliPiperNotConnected as exc:
        return _not_connected(exc)
    except service.ChiliPiperBookingError as exc:
        return Response({'error': exc.message, **exc.details}, status=exc.status_code)
    except ChiliPiperError as exc:
        return _chili_error_response(exc)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def chili_piper_book_confirm(request, workspace_id):
    """POST .../chili-piper/book/confirm/ {route_id, start_time, event_name?, notes?, workspace_event_id?}
    — books one offered slot; the optional fields go on the DemoBooking."""
    denied = permissions.require_workspace_member(request, workspace_id)
    if denied:
        return denied

    route_id = (request.data.get('route_id') or '').strip()
    start_time = (request.data.get('start_time') or '').strip()
    if not route_id or not start_time:
        return Response({'error': 'route_id and start_time are required'}, status=400)
    if not service.UUID_RE.match(route_id):
        return Response({'error': 'Routing session not found'}, status=404)

    routing = get_object_or_404(
        ChiliPiperRouting.objects.select_related('workspace', 'lead', 'lead__person', 'lead__event'),
        route_id=route_id,
        workspace_id=workspace_id,
    )
    if routing.status != ChiliPiperRouting.Status.SLOTS_OFFERED:
        return Response(
            {'error': 'This routing session is already booked or not bookable.', 'status': routing.status},
            status=status.HTTP_409_CONFLICT,
        )

    # Validate the Event before booking: a bad id must not leave a Chili Piper
    # meeting with no DemoBooking behind it.
    try:
        workspace_event = resolve_workspace_event(
            workspace=routing.workspace, payload=request.data, lead=routing.lead
        )
    except DemoBookingCreateError as exc:
        return Response(exc.payload, status=exc.status_code)
    booking_fields = {
        'event_name': str(request.data.get('event_name') or ''),
        'notes': str(request.data.get('notes') or ''),
        'workspace_event': workspace_event,
    }

    try:
        connection = service.get_active_connection(workspace_id)
        routing = service.schedule_routing(
            connection=connection,
            routing=routing,
            start_time=start_time,
            user=request.user,
            booking_fields=booking_fields,
        )
    except service.ChiliPiperNotConnected as exc:
        return _not_connected(exc)
    except service.ChiliPiperBookingError as exc:
        return Response({'error': exc.message, **exc.details}, status=exc.status_code)
    except ChiliPiperError as exc:
        return _chili_error_response(exc)

    return Response(_routing_payload(routing))


def _routing_payload(routing: ChiliPiperRouting) -> dict:
    booking = routing.demo_booking
    return {
        'id': str(routing.id),
        'lead_id': str(routing.lead_id) if routing.lead_id else None,
        'router_slug': routing.router_slug,
        'route_id': routing.route_id,
        'status': routing.status,
        'routing_link': routing.routing_link,
        'scheduling_allowed': routing.scheduling_allowed,
        'start_times': routing.start_times,
        'duration': routing.duration,
        'meeting_id': routing.meeting_id,
        'start_time': routing.start_time.isoformat() if routing.start_time else None,
        'demo_booking_id': str(booking.id) if booking else None,
        'assigned_user_slug': routing.assigned_user_slug or None,
        'assignment_note': routing.assignment_note or None,
        'end_time': booking.end_time.isoformat() if booking else None,
    }


# -- configuration page ----------------------------------------------------------


@api_view(['GET', 'PUT'])
@permission_classes([IsAuthenticated])
def chili_piper_config(request, workspace_id):
    """
    GET .../chili-piper/config/?router_slug=  — members; router_slug previews a router switch
    PUT .../chili-piper/config/               — admins; {default_router_slug, calendar_assignment,
                                                field_mappings: [{source, target}], static_mappings: [{target, value}]}
    """
    if request.method == 'GET':
        denied = permissions.require_workspace_member(request, workspace_id)
    else:
        denied = permissions.require_workspace_admin(request, workspace_id)
    if denied:
        return denied

    try:
        connection = service.get_active_connection(workspace_id)
    except service.ChiliPiperNotConnected as exc:
        return _not_connected(exc)

    if request.method == 'GET':
        preview = request.query_params.get('router_slug')
        return Response(cp_settings.config_payload(connection, preview_router_slug=preview))

    if not isinstance(request.data, dict):
        return Response({'error': 'Expected a JSON object'}, status=400)
    try:
        _, warnings = cp_settings.save_settings(connection, dict(request.data), actor=request.user)
    except cp_settings.SettingsValidationError as exc:
        return Response({'error': 'Invalid Chili Piper settings', 'errors': exc.errors}, status=400)
    except service.ChiliPiperNotConnected as exc:
        return _not_connected(exc)
    except ChiliPiperError as exc:
        return _chili_error_response(exc)

    connection.refresh_from_db()
    return Response({**cp_settings.config_payload(connection), 'warnings': warnings})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def chili_piper_config_test(request, workspace_id):
    """
    POST .../chili-piper/config/test/  {live?: bool, email?: str, router_slug?: str}  — admins.
    Pings and previews the form; live=true also routes a test lead and returns the link.
    Never books a meeting and never stores a routing session.
    """
    denied = permissions.require_workspace_admin(request, workspace_id)
    if denied:
        return denied
    try:
        connection = service.get_active_connection(workspace_id)
    except service.ChiliPiperNotConnected as exc:
        return _not_connected(exc)

    live = request.data.get('live') in (True, 'true', '1', 1)
    email = (request.data.get('email') or '').strip()
    if email and ('@' not in email or len(email) > 254):
        return Response({'error': 'Enter a valid email address'}, status=400)
    router_slug = (request.data.get('router_slug') or '').strip()
    try:
        result = cp_settings.run_test(
            connection, request.user, live=live, email=email, router_slug=router_slug
        )
    except service.ChiliPiperNotConnected as exc:
        return _not_connected(exc)
    except service.ChiliPiperBookingError as exc:
        return Response({'error': exc.message, **exc.details}, status=exc.status_code)
    except ChiliPiperError as exc:
        return _chili_error_response(exc)
    return Response(result)
