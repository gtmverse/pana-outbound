from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from django.core.paginator import EmptyPage, PageNotAnInteger, Paginator
from django.db.models import Q, Value, CharField
from django.db.models.functions import Coalesce
from django.utils.dateparse import parse_date, parse_datetime
from django.utils import timezone as django_timezone
import logging
from apps.leads.models import DemoBooking, Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership
from datetime import datetime
import uuid as uuid_lib
from apps.leads.services.demo_booking_conversion import (
    apply_demo_engagement_to_lead,
    convert_demo_booking_to_lead,
    get_demo_bookings_settings,
    maybe_auto_convert_demo_booking,
    set_demo_bookings_settings,
)
from apps.leads.services.demo_booking_create import (
    DemoBookingCreateError,
    resolve_workspace_event,
)
from apps.leads.services.demo_booking_overlap import (
    find_overlapping_demo_booking,
    overlap_conflict_payload,
    should_check_demo_booking_overlap,
)
from common.permissions_service import require_permission_for_workspace

logger = logging.getLogger(__name__)


def _require_demo_permission(user, workspace, action: str) -> None:
    require_permission_for_workspace(user, workspace, 'demo', action)


def _resolve_demo_booking_person_id(lead, person_id):
    """
    Resolve a valid Person PK for demo booking create.

    Prefer the linked lead's person. Client-supplied person_id is only used when
    no lead is linked, and only if that Person still exists (avoids FK 500s from
    stale IDs after merges/cache).
    """
    candidates = []
    if lead is not None and getattr(lead, "person_id", None):
        candidates.append(lead.person_id)
    if person_id:
        candidates.append(person_id)

    seen = set()
    for pid in candidates:
        key = str(pid)
        if key in seen:
            continue
        seen.add(key)
        if Person.objects.filter(pk=pid).exists():
            return pid
    return None



def _workspace_event_summary(booking):
    """Minimal workspace Event info for API (from DemoBooking.workspace_event)."""
    ev = booking.workspace_event
    if not ev:
        return None
    return {
        "id": str(ev.id),
        "name": ev.name,
        "start_date": ev.start_date.isoformat() if ev.start_date else None,
    }


def _event_channel_from_workspace_event(ev):
    if not ev:
        return ""
    if getattr(ev, "event_type_id", None) and ev.event_type:
        return getattr(ev.event_type, "name", "") or ""
    if getattr(ev, "category_id", None) and ev.category:
        return getattr(ev.category, "name", "") or ""
    return ""


def get_user_workspace(user):
    """Align with /api/v1/users/me active_workspace (newest active membership first)."""
    membership = (
        WorkspaceMembership.objects.filter(user=user, is_active=True)
        .select_related("workspace")
        .order_by("-created_at")
        .first()
    )
    if membership:
        return membership.workspace
    return Workspace.objects.filter(owner=user).first()


def _resolve_workspace_for_user(user, workspace_id=None):
    """Resolve workspace by id with membership check, or fall back to user workspace."""
    if workspace_id:
        wid = str(workspace_id).strip()
        if not WorkspaceMembership.objects.filter(
            user=user, workspace_id=wid, is_active=True
        ).exists():
            return None, "forbidden"
        try:
            return Workspace.objects.get(pk=wid), None
        except Workspace.DoesNotExist:
            return None, "not_found"
    workspace = get_user_workspace(user)
    if not workspace:
        return None, "missing"
    return workspace, None


def _workspace_from_request(request):
    """Read workspace_id from query/body and resolve with membership check."""
    wid = request.query_params.get("workspace_id")
    if not wid and request.method in ("POST", "PUT", "PATCH", "DELETE"):
        wid = request.data.get("workspace_id")
    return _resolve_workspace_for_user(request.user, wid)


def _workspace_error_response(err):
    if err == "forbidden":
        return Response(
            {"detail": "You do not have access to this workspace."},
            status=status.HTTP_403_FORBIDDEN,
        )
    if err == "not_found":
        return Response({"detail": "Workspace not found."}, status=status.HTTP_404_NOT_FOUND)
    return Response({"error": "User has no workspace"}, status=status.HTTP_400_BAD_REQUEST)


def _parse_iso_datetime(value):
    """Parse ISO 8601 from the client (e.g. JS toISOString with Z) for DateTimeField."""
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value
    s = str(value).strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    dt = parse_datetime(s)
    if dt is None:
        return None
    if django_timezone.is_naive(dt):
        dt = django_timezone.make_aware(dt, django_timezone.utc)
    return dt


def _fmt_dt(dt):
    return dt.isoformat() if dt else None


def sync_demo_booking_to_calendar(booking, user, workspace):
    """
    Sync updates of a DemoBooking instance to Google or Microsoft Calendar.
    """
    event_id = booking.calendar_event_id
    provider = booking.calendar_provider
    if not event_id or not provider:
        return

    # Prepare event data
    event_data = {
        'name': booking.event_name or f"Demo: {booking.lead_name}",
        'description': booking.notes or '',
        'start_date': booking.start_time.isoformat() if booking.start_time else None,
        'end_date': booking.end_time.isoformat() if booking.end_time else None,
        'timezone': booking.timezone or 'UTC',
        'online_meeting_enabled': booking.mode in ('google_meet', 'microsoft_teams', 'virtual'),
    }
    if booking.lead_email:
        event_data['invited_users'] = [booking.lead_email]

    if not event_data['start_date'] or not event_data['end_date']:
        return

    if provider == 'google':
        from apps.integrations.services.calendar_service import CalendarService
        try:
            oauth_token = CalendarService.get_workspace_google_token(workspace, user)
            if oauth_token:
                access_token = CalendarService.ensure_valid_token(oauth_token)
                
                def do_update(token):
                    return CalendarService.update_calendar_event(token, event_id, event_data)
                
                try:
                    result = do_update(access_token)
                except Exception as e:
                    if "401" in str(e):
                        access_token = CalendarService.ensure_valid_token(oauth_token, force_refresh=True)
                        result = do_update(access_token)
                    else:
                        raise e
                
                # Update meeting/web link if returned
                booking.meeting_link = CalendarService._extract_meet_link(result) or booking.meeting_link
                booking.calendar_web_link = result.get('htmlLink') or booking.calendar_web_link
                booking.calendar_sync_status = 'success'
                booking.calendar_last_synced_at = django_timezone.now()
                booking.save(update_fields=[
                    'meeting_link',
                    'calendar_web_link',
                    'calendar_sync_status',
                    'calendar_last_synced_at'
                ])
        except Exception as e:
            import logging
            logger = logging.getLogger(__name__)
            logger.debug("Failed to sync DemoBooking update to Google Calendar: %s", e)
            booking.calendar_sync_status = 'failed'
            booking.save(update_fields=['calendar_sync_status'])

    elif provider == 'microsoft':
        from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService
        try:
            oauth_token = MicrosoftCalendarService.get_workspace_microsoft_token(workspace, user)
            if oauth_token:
                access_token = MicrosoftCalendarService.ensure_valid_token(oauth_token)
                
                def do_update(token):
                    return MicrosoftCalendarService.update_calendar_event(token, event_id, event_data)
                
                try:
                    result = do_update(access_token)
                except Exception as e:
                    if "401" in str(e) or "expired" in str(e).lower():
                        access_token = MicrosoftCalendarService.ensure_valid_token(oauth_token, force_refresh=True)
                        result = do_update(access_token)
                    else:
                        raise e

                # Update meeting/web link if returned
                online_meeting = result.get("onlineMeeting") or {}
                booking.meeting_link = online_meeting.get("joinUrl", "") or booking.meeting_link
                booking.calendar_web_link = result.get("webLink", "") or booking.calendar_web_link
                booking.calendar_sync_status = 'success'
                booking.calendar_last_synced_at = django_timezone.now()
                booking.save(update_fields=[
                    'meeting_link',
                    'calendar_web_link',
                    'calendar_sync_status',
                    'calendar_last_synced_at'
                ])
        except Exception as e:
            import logging
            logger = logging.getLogger(__name__)
            logger.debug("Failed to sync DemoBooking update to Microsoft Calendar: %s", e)
            booking.calendar_sync_status = 'failed'
            booking.save(update_fields=['calendar_sync_status'])


def delete_demo_booking_from_calendar(booking, user, workspace):
    """
    Delete the associated calendar event for a DemoBooking.
    """
    event_id = booking.calendar_event_id
    provider = booking.calendar_provider
    if not event_id or not provider:
        return

    if provider == 'google':
        from apps.integrations.services.calendar_service import CalendarService
        try:
            oauth_token = CalendarService.get_workspace_google_token(workspace, user)
            if oauth_token:
                access_token = CalendarService.ensure_valid_token(oauth_token)
                CalendarService.delete_calendar_event(access_token, event_id)
        except Exception as e:
            import logging
            logger = logging.getLogger(__name__)
            logger.debug("Failed to delete Google Calendar event for demo booking: %s", e)

    elif provider == 'microsoft':
        from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService
        try:
            oauth_token = MicrosoftCalendarService.get_workspace_microsoft_token(workspace, user)
            if oauth_token:
                access_token = MicrosoftCalendarService.ensure_valid_token(oauth_token)
                MicrosoftCalendarService.delete_calendar_event(access_token, event_id)
        except Exception as e:
            import logging
            logger = logging.getLogger(__name__)
            logger.debug("Failed to delete Microsoft Calendar event for demo booking: %s", e)


def _log_demo_booking_lead_activity(booking, user, action, details, changes=None):
    """Record LeadActivity when a demo booking is linked to a lead."""
    lead = getattr(booking, "lead", None)
    if lead is None:
        return
    try:
        from apps.leads.models.activity import LeadActivity

        LeadActivity.objects.create(
            lead=lead,
            user=user,
            action=action,
            details=(details or "")[:2000],
            changes=changes if changes else {},
        )
    except Exception:
        pass


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_demo_bookings(request):
    """
    List all demo bookings for the user's workspace.
    GET /api/v1/demo-bookings/
    
    Query params:
    - workspace_id: UUID of workspace (must be an active membership). Recommended for dashboards.
    - page, page_size (default 10, max 100): pagination
    - status: Filter by status
    - source: Filter by source
    - mode: Filter by mode
    - sales_rep: Filter by assigned sales rep (email, case-insensitive)
    - workspace_event_id: Filter by linked workspace event UUID
    - lead_id: Filter by linked Lead UUID (e.g. lead detail demo tab)
    - start_date_from: Filter demo start_time date >= YYYY-MM-DD
    - start_date_to: Filter demo start_time date <= YYYY-MM-DD
    - search: Search by lead name, email, or event name
    - conversion: Filter by lead conversion — all (default), converted, unconverted
    - ordering: Sort field, optional leading '-' for descending. One of:
      lead_name, event_name, company, start_time, created_at, sales_rep, source,
      mode, status, notes. Default: -start_time

    Response: { count, results, summary } where summary has workspace-wide
    totals for the current filters (for metric cards).
    """
    wid = request.query_params.get("workspace_id")
    if wid:
        wid = str(wid).strip()
        if not WorkspaceMembership.objects.filter(
            user=request.user, workspace_id=wid, is_active=True
        ).exists():
            return Response(
                {"detail": "You do not have access to this workspace."},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            workspace = Workspace.objects.get(pk=wid)
        except Workspace.DoesNotExist:
            return Response(
                {"detail": "Workspace not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
    else:
        workspace, err = _resolve_workspace_for_user(request.user, None)
        if err == "missing":
            return _workspace_error_response(err)
        if err:
            return _workspace_error_response(err)

    _require_demo_permission(request.user, workspace, 'read')
    
    bookings = DemoBooking.objects.filter(workspace=workspace).select_related(
        "rep",
        "workspace_event",
    )
    
    # Apply filters
    status_filter = (request.query_params.get('status') or '').strip()
    if status_filter and status_filter.lower() != 'all':
        bookings = bookings.filter(status=status_filter)

    source_filter = (request.query_params.get('source') or '').strip()
    if source_filter and source_filter.lower() != 'all':
        bookings = bookings.filter(source=source_filter)

    mode_filter = (request.query_params.get('mode') or '').strip()
    if mode_filter and mode_filter.lower() != 'all':
        bookings = bookings.filter(mode=mode_filter)

    sales_rep_filter = (request.query_params.get('sales_rep') or '').strip()
    if sales_rep_filter and sales_rep_filter.lower() != 'all':
        bookings = bookings.filter(rep__email__iexact=sales_rep_filter)

    workspace_event_id_filter = (request.query_params.get('workspace_event_id') or '').strip()
    if workspace_event_id_filter and workspace_event_id_filter.lower() != 'all':
        bookings = bookings.filter(workspace_event_id=workspace_event_id_filter)

    conversion_filter = (request.query_params.get('conversion') or '').strip().lower()
    if conversion_filter == 'converted':
        bookings = bookings.filter(lead_id__isnull=False)
    elif conversion_filter == 'unconverted':
        bookings = bookings.filter(lead_id__isnull=True)

    lead_id_filter = (request.query_params.get('lead_id') or '').strip()
    if lead_id_filter:
        try:
            uuid_lib.UUID(lead_id_filter)
        except ValueError:
            return Response(
                {'detail': 'Invalid lead_id. Use a UUID.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        bookings = bookings.filter(lead_id=lead_id_filter)

    start_date_from = (request.query_params.get('start_date_from') or '').strip()
    if start_date_from:
        parsed_from = parse_date(start_date_from)
        if parsed_from is None:
            return Response(
                {'detail': 'Invalid start_date_from. Use YYYY-MM-DD.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        bookings = bookings.filter(start_time__date__gte=parsed_from)

    start_date_to = (request.query_params.get('start_date_to') or '').strip()
    if start_date_to:
        parsed_to = parse_date(start_date_to)
        if parsed_to is None:
            return Response(
                {'detail': 'Invalid start_date_to. Use YYYY-MM-DD.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Inclusive upper bound on date for predictable UX.
        bookings = bookings.filter(start_time__date__lte=parsed_to)

    if start_date_from and start_date_to:
        parsed_from = parse_date(start_date_from)
        parsed_to = parse_date(start_date_to)
        if parsed_from and parsed_to and parsed_from > parsed_to:
            return Response(
                {'detail': 'start_date_from cannot be greater than start_date_to.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
    
    search_query = request.query_params.get('search')
    if search_query:
        bookings = bookings.filter(
            Q(lead_name__icontains=search_query) |
            Q(lead_email__icontains=search_query) |
            Q(event_name__icontains=search_query) |
            Q(workspace_event__name__icontains=search_query)
        )

    from apps.common.condition_filters import apply_demo_booking_condition_filters

    bookings = apply_demo_booking_condition_filters(bookings, request)

    bookings = bookings.annotate(
        _event_display_sort=Coalesce(
            'workspace_event__name',
            Value(''),
            output_field=CharField(),
        )
    )

    ordering_map = {
        'lead_name': 'lead_name',
        'event_name': '_event_display_sort',
        'company': 'company',
        'start_time': 'start_time',
        'created_at': 'created_at',
        'sales_rep': 'rep__email',
        'source': 'source',
        'mode': 'mode',
        'status': 'status',
        'notes': 'notes',
    }
    ordering_raw = (request.query_params.get('ordering') or '-start_time').strip()
    descending = ordering_raw.startswith('-')
    okey = ordering_raw[1:] if descending else ordering_raw
    if okey in ordering_map:
        f = ordering_map[okey]
        bookings = bookings.order_by(f'-{f}' if descending else f)
    else:
        bookings = bookings.order_by('-start_time')

    total = bookings.count()
    completed_count = bookings.filter(status__iexact='completed').count()
    no_show_count = bookings.filter(status__iexact='no-show').count()
    no_show_rate = round((no_show_count / total) * 100) if total else 0

    summary = {
        'total': total,
        'completed': completed_count,
        'no_show_count': no_show_count,
        'no_show_rate_percent': no_show_rate,
        'conversion_to_revenue': 0,
    }

    if total == 0:
        return Response({
            'count': 0,
            'results': [],
            'summary': summary,
        })

    try:
        page_size = int(request.query_params.get('page_size', 10))
    except (TypeError, ValueError):
        page_size = 10
    page_size = max(1, min(page_size, 100))

    try:
        page_num = int(request.query_params.get('page', 1))
    except (TypeError, ValueError):
        page_num = 1

    paginator = Paginator(bookings, page_size)
    try:
        page_obj = paginator.page(page_num)
    except PageNotAnInteger:
        page_obj = paginator.page(1)
    except EmptyPage:
        page_obj = paginator.page(paginator.num_pages)

    data = []
    for booking in page_obj.object_list:
        data.append({
            'id': str(booking.id),
            'lead_name': booking.lead_name,
            'lead_email': booking.lead_email,
            'company': booking.company,
            'event_name': booking.event_name or '',
            'hubspot_meeting_id': booking.hubspot_meeting_id or '',
            'start_time': booking.start_time.isoformat(),
            'end_time': booking.end_time.isoformat(),
            'timezone': booking.timezone,
            'status': booking.status,
            'source': booking.source,
            'mode': booking.mode,
            'sales_rep': booking.rep.email if booking.rep else None,
            'notes': booking.notes,
            'meeting_link': booking.meeting_link or booking.calendly_meeting_url,
            'calendly_cancel_url': booking.calendly_cancel_url,
            'calendly_reschedule_url': booking.calendly_reschedule_url,
            'created_at': booking.created_at.isoformat(),
            'updated_at': booking.updated_at.isoformat(),
            'converted_to_lead': booking.lead_id is not None,
            'lead_id': str(booking.lead_id) if booking.lead_id else None,
            'workspace_event': _workspace_event_summary(booking),
            'calendar_event_id': booking.calendar_event_id or '',
            'calendar_web_link': booking.calendar_web_link or '',
            'calendar_provider': booking.calendar_provider or '',
            'calendar_sync_status': booking.calendar_sync_status or '',
            'calendar_last_synced_at': booking.calendar_last_synced_at.isoformat() if booking.calendar_last_synced_at else None,
        })

    return Response({
        'count': paginator.count,
        'results': data,
        'summary': summary,
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_demo_booking(request, booking_id):
    """
    Get a single demo booking.
    GET /api/v1/demo-bookings/:id/

    Query params:
    - workspace_id: UUID (recommended). Scopes lookup to that workspace; required when
      the booking is not in the user's default/active workspace.
    """
    workspace, err = _workspace_from_request(request)
    if err:
        return _workspace_error_response(err)

    _require_demo_permission(request.user, workspace, 'read')
    
    try:
        booking = DemoBooking.objects.select_related(
            "rep",
            "workspace_event",
            "workspace_event__event_type",
            "workspace_event__category",
        ).get(id=booking_id, workspace=workspace)
    except DemoBooking.DoesNotExist:
        return Response(
            {'error': 'Booking not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    data = {
        'id': str(booking.id),
        'lead_name': booking.lead_name,
        'lead_email': booking.lead_email,
        'company': booking.company,
        'event_name': booking.event_name or '',
        'start_time': booking.start_time.isoformat(),
        'end_time': booking.end_time.isoformat(),
        'timezone': booking.timezone,
        'status': booking.status,
        'source': booking.source,
        'mode': booking.mode,
        'sales_rep': booking.rep.email if booking.rep else None,
        'notes': booking.notes,
        'meeting_link': booking.meeting_link or booking.calendly_meeting_url,
        'calendly_cancel_url': booking.calendly_cancel_url,
        'calendly_reschedule_url': booking.calendly_reschedule_url,
        'raw_calendly_data': booking.raw_calendly_data,
        'created_at': booking.created_at.isoformat(),
        'updated_at': booking.updated_at.isoformat(),
        'converted_to_lead': booking.lead_id is not None,
        'lead_id': str(booking.lead_id) if booking.lead_id else None,
        'workspace_event': _workspace_event_summary(booking),
        'calendar_event_id': booking.calendar_event_id or '',
        'calendar_web_link': booking.calendar_web_link or '',
        'calendar_provider': booking.calendar_provider or '',
        'calendar_sync_status': booking.calendar_sync_status or '',
        'calendar_last_synced_at': booking.calendar_last_synced_at.isoformat() if booking.calendar_last_synced_at else None,
    }
    
    return Response(data)


@api_view(['PUT'])
@permission_classes([IsAuthenticated])
def update_demo_booking(request, booking_id):
    """
    Update a demo booking.
    PUT /api/v1/demo-bookings/:id/update/
    """
    workspace, err = _workspace_from_request(request)
    if err:
        return _workspace_error_response(err)

    _require_demo_permission(request.user, workspace, 'edit')

    try:
        booking = DemoBooking.objects.select_related(
            "lead", "rep", "created_by", "workspace"
        ).get(
            id=booking_id, workspace=workspace
        )
    except DemoBooking.DoesNotExist:
        return Response(
            {'error': 'Booking not found'},
            status=status.HTTP_404_NOT_FOUND
        )

    old_status = booking.status
    old_notes = booking.notes or ""
    old_rep_email = booking.rep.email if booking.rep else None
    old_start = booking.start_time
    old_end = booking.end_time
    old_event_name = booking.event_name or ""
    old_mode = booking.mode or ""
    old_meeting_link = booking.meeting_link or ""
    old_workspace_event_id = booking.workspace_event_id

    # Update allowed fields
    if 'event_name' in request.data:
        booking.event_name = request.data.get('event_name') or ''
    if 'workspace_event_id' in request.data:
        ws_ev_id = request.data.get('workspace_event_id')
        if ws_ev_id is None or ws_ev_id == '':
            booking.workspace_event = None
        else:
            from apps.events.models import Event
            try:
                booking.workspace_event = Event.objects.get(
                    id=ws_ev_id,
                    workspace=workspace,
                )
            except Event.DoesNotExist:
                return Response(
                    {'error': 'Event not found'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
    if 'start_time' in request.data:
        st = _parse_iso_datetime(request.data['start_time'])
        if st is None:
            return Response(
                {'error': 'Invalid start_time. Use ISO 8601 datetime.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        booking.start_time = st
    if 'end_time' in request.data:
        et = _parse_iso_datetime(request.data['end_time'])
        if et is None:
            return Response(
                {'error': 'Invalid end_time. Use ISO 8601 datetime.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        booking.end_time = et
    if booking.start_time and booking.end_time and booking.end_time <= booking.start_time:
        return Response(
            {'error': 'end_time must be after start_time.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Overlap only when the booking's time window actually changes, or when
    # reactivating a cancelled booking into a slot that may already be taken.
    # Status-only updates (Scheduled → Attended / No-show / …) must never 409 —
    # even if a client accidentally echoes the same start/end timestamps.
    from apps.leads.services.demo_booking_overlap import OVERLAP_EXCLUDED_STATUSES

    incoming_status = None
    if 'status' in request.data:
        incoming_status = (request.data.get('status') or '').strip().lower()
        incoming_status = DemoBooking.STATUS_ALIASES.get(
            incoming_status, incoming_status
        )

    times_in_payload = 'start_time' in request.data or 'end_time' in request.data
    slot_changed = (
        booking.start_time != old_start or booking.end_time != old_end
    )
    reactivating = (
        incoming_status is not None
        and old_status in OVERLAP_EXCLUDED_STATUSES
        and incoming_status not in OVERLAP_EXCLUDED_STATUSES
    )
    needs_overlap_check = (times_in_payload and slot_changed) or reactivating
    if needs_overlap_check and should_check_demo_booking_overlap(
        mode=booking.mode, source=booking.source
    ):
        conflict = find_overlapping_demo_booking(
            workspace,
            booking.start_time,
            booking.end_time,
            exclude_booking_id=booking.id,
        )
        if conflict:
            return Response(
                overlap_conflict_payload(conflict),
                status=status.HTTP_409_CONFLICT,
            )

    if 'mode' in request.data:
        m = (request.data.get('mode') or '').strip()
        valid_modes = {c[0] for c in DemoBooking.MODE_CHOICES}
        if m and m not in valid_modes:
            return Response(
                {'error': f'Invalid mode. Allowed: {", ".join(sorted(valid_modes))}'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        booking.mode = m

    if 'meeting_link' in request.data:
        booking.meeting_link = request.data.get('meeting_link') or ''
    if 'calendar_event_id' in request.data:
        booking.calendar_event_id = request.data.get('calendar_event_id') or ''
    if 'calendar_web_link' in request.data:
        booking.calendar_web_link = request.data.get('calendar_web_link') or ''
    if 'calendar_provider' in request.data:
        booking.calendar_provider = request.data.get('calendar_provider') or ''
    if 'calendar_sync_status' in request.data:
        booking.calendar_sync_status = request.data.get('calendar_sync_status') or ''
    if 'calendar_last_synced_at' in request.data:
        booking.calendar_last_synced_at = _parse_iso_datetime(request.data.get('calendar_last_synced_at')) if request.data.get('calendar_last_synced_at') else None

    if 'status' in request.data:
        st_val = incoming_status or ''
        valid_status = {c[0] for c in DemoBooking.STATUS_CHOICES}
        if st_val not in valid_status:
            allowed = sorted({c[0] for c in DemoBooking.MEETING_STATUS_CHOICES})
            return Response(
                {'error': f'Invalid status. Allowed: {", ".join(allowed)}'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        booking.status = st_val
    if 'notes' in request.data:
        booking.notes = request.data['notes']
    if 'sales_rep' in request.data:
        from apps.users.models import User
        sr = request.data.get('sales_rep')
        if sr is None or (isinstance(sr, str) and not sr.strip()):
            booking.rep = None
        else:
            try:
                booking.rep = User.objects.get(email=sr)
            except User.DoesNotExist:
                pass

    booking.save()

    time_changed = (
        ("start_time" in request.data and booking.start_time != old_start)
        or ("end_time" in request.data and booking.end_time != old_end)
    )
    title_changed = (
        "event_name" in request.data
        and (booking.event_name or "") != old_event_name
    )
    status_changed = "status" in request.data and booking.status != old_status

    if status_changed and booking.status == "completed":
        try:
            from apps.leads.services.lifecycle import stamp_demo_attended

            stamp_demo_attended(booking)
        except Exception:
            logger.exception(
                "Failed to stamp demo_attended_date for booking %s",
                booking.id,
            )

    external_warnings: list[str] = []
    try:
        from apps.leads.services.demo_booking_external_sync import (
            sync_demo_booking_after_update,
        )

        external_warnings = sync_demo_booking_after_update(
            workspace,
            booking,
            request.user,
            time_changed=time_changed,
            title_changed=title_changed,
            status_changed=status_changed,
        )
    except Exception:
        logger.exception(
            "External demo booking sync failed after update for booking %s",
            booking.id,
        )

    # Sync Microsoft (and provider-tagged) calendar updates
    sync_demo_booking_to_calendar(booking, request.user, workspace)

    if booking.lead_id:
        changes = {}
        if "status" in request.data and booking.status != old_status:
            changes["status"] = {"old": old_status, "new": booking.status}
        if "notes" in request.data and (booking.notes or "") != old_notes:
            changes["notes"] = {"old": old_notes, "new": booking.notes or ""}
        if "sales_rep" in request.data:
            new_rep_email = booking.rep.email if booking.rep else None
            if new_rep_email != old_rep_email:
                changes["sales_rep"] = {
                    "old": old_rep_email,
                    "new": new_rep_email,
                }
        if "event_name" in request.data and (booking.event_name or "") != old_event_name:
            changes["event_name"] = {
                "old": old_event_name,
                "new": booking.event_name or "",
            }
        if "workspace_event_id" in request.data:
            new_ws_id = (
                str(booking.workspace_event_id) if booking.workspace_event_id else None
            )
            old_ws_id = (
                str(old_workspace_event_id) if old_workspace_event_id else None
            )
            if new_ws_id != old_ws_id:
                changes["workspace_event_id"] = {"old": old_ws_id, "new": new_ws_id}
        if "start_time" in request.data and _fmt_dt(booking.start_time) != _fmt_dt(old_start):
            changes["start_time"] = {
                "old": _fmt_dt(old_start),
                "new": _fmt_dt(booking.start_time),
            }
        if "end_time" in request.data and _fmt_dt(booking.end_time) != _fmt_dt(old_end):
            changes["end_time"] = {
                "old": _fmt_dt(old_end),
                "new": _fmt_dt(booking.end_time),
            }
        if "mode" in request.data and (booking.mode or "") != old_mode:
            changes["mode"] = {"old": old_mode, "new": booking.mode or ""}
        if "meeting_link" in request.data and (booking.meeting_link or "") != old_meeting_link:
            changes["meeting_link"] = {
                "old": old_meeting_link,
                "new": booking.meeting_link or "",
            }
        if changes:
            _log_demo_booking_lead_activity(
                booking,
                request.user,
                "demo_booking_updated",
                "Demo booking updated",
                changes=changes,
            )

    try:
        from apps.notifications.emitters import emit_notification_event
        if booking.status != old_status:
            emit_notification_event(
                workspace_id=workspace.id,
                event_type='demo_booking.status_changed',
                payload={
                    'booking_id': str(booking.id),
                    'new_status': booking.status,
                    'old_status': old_status,
                    'lead_name': booking.lead_name or '',
                    'actor_id': str(request.user.id),
                    'target_url': f'/events/{workspace.id}/demo-bookings/{booking.id}',
                },
            )
    except Exception:
        pass

    response_payload = {
        'id': str(booking.id),
        'status': booking.status,
        'notes': booking.notes,
        'message': 'Booking updated successfully',
    }
    if external_warnings:
        response_payload['external_sync_warnings'] = external_warnings
    return Response(response_payload)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def check_demo_booking_overlap(request):
    """
    Pre-check whether a demo slot conflicts before creating external Meet/Teams events.
    POST /api/v1/demo-bookings/check-overlap/
    Body: workspace_id?, start_time, end_time, mode?, source?, exclude_booking_id?
    """
    from apps.leads.services.demo_booking_create import (
        DemoBookingCreateError,
        validate_demo_booking_schedule,
    )

    wid = request.data.get("workspace_id")
    workspace, err = _resolve_workspace_for_user(request.user, wid)
    if err:
        return _workspace_error_response(err)

    _require_demo_permission(request.user, workspace, 'create')

    exclude_id = request.data.get('exclude_booking_id') or None
    if exclude_id == '':
        exclude_id = None

    try:
        validate_demo_booking_schedule(
            workspace,
            {
                'start_time': request.data.get('start_time'),
                'end_time': request.data.get('end_time'),
                'mode': request.data.get('mode') or 'virtual',
                'source': request.data.get('source') or 'manual',
            },
            exclude_booking_id=exclude_id,
        )
    except DemoBookingCreateError as exc:
        return Response(exc.payload, status=exc.status_code)

    return Response({'ok': True, 'available': True}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_demo_booking(request):
    """
    Create a manual demo booking.
    POST /api/v1/demo-bookings/
    """
    wid = request.data.get("workspace_id")
    if wid:
        wid = str(wid).strip()
        if not WorkspaceMembership.objects.filter(
            user=request.user, workspace_id=wid, is_active=True
        ).exists():
            return Response(
                {"detail": "You do not have access to this workspace."},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            workspace = Workspace.objects.get(pk=wid)
        except Workspace.DoesNotExist:
            return Response(
                {"detail": "Workspace not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
    else:
        workspace = get_user_workspace(request.user)
        if not workspace:
            return Response(
                {'error': 'User has no workspace'},
                status=status.HTTP_400_BAD_REQUEST
            )

    _require_demo_permission(request.user, workspace, 'create')
    
    required_fields = ['lead_name', 'lead_email', 'start_time', 'end_time']
    for field in required_fields:
        if field not in request.data:
            return Response(
                {'error': f'Missing required field: {field}'},
                status=status.HTTP_400_BAD_REQUEST
            )
    
    lead_id = request.data.get('lead_id')
    person_id = request.data.get('person_id') or None
    if person_id == '':
        person_id = None

    # Optional: Verify lead belongs to workspace if provided
    lead = None
    if lead_id:
        try:
            lead = Lead.objects.select_related('person').get(
                id=lead_id, workspace=workspace
            )
        except Lead.DoesNotExist:
            return Response(
                {'error': 'Lead not found in this workspace'},
                status=status.HTTP_404_NOT_FOUND
            )

    # Prefer the lead's person; ignore stale/invalid client person_id to avoid FK errors
    person_id = _resolve_demo_booking_person_id(lead, person_id)

    start_time = _parse_iso_datetime(request.data['start_time'])
    end_time = _parse_iso_datetime(request.data['end_time'])
    if start_time is None or end_time is None:
        return Response(
            {'error': 'Invalid start_time/end_time. Use ISO 8601 datetime.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if end_time <= start_time:
        return Response(
            {'error': 'end_time must be after start_time.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    booking_mode = request.data.get('mode', 'virtual')
    booking_source = request.data.get('source', 'manual')
    if should_check_demo_booking_overlap(mode=booking_mode, source=booking_source):
        conflict = find_overlapping_demo_booking(
            workspace,
            start_time,
            end_time,
        )
        if conflict:
            return Response(
                overlap_conflict_payload(conflict),
                status=status.HTTP_409_CONFLICT,
            )

    rep_id = request.data.get('rep_id') or None
    if rep_id == '':
        rep_id = None

    try:
        workspace_event = resolve_workspace_event(
            workspace=workspace,
            payload=request.data,
            lead=lead,
        )
    except DemoBookingCreateError as exc:
        return Response(exc.payload, status=exc.status_code)

    create_kwargs = {
        'workspace': workspace,
        'lead': lead,
        'person_id': person_id,
        'lead_name': request.data['lead_name'],
        'lead_email': request.data['lead_email'],
        'company': request.data.get('company', ''),
        'event_name': request.data.get('event_name', ''),
        'workspace_event': workspace_event,
        'start_time': start_time,
        'end_time': end_time,
        'timezone': request.data.get('timezone', 'UTC'),
        'status': request.data.get('status', 'scheduled'),
        'source': booking_source,
        'mode': booking_mode,
        'notes': request.data.get('notes', ''),
        'meeting_link': request.data.get('meeting_link', ''),
        'calendar_event_id': request.data.get('calendar_event_id', ''),
        'calendar_web_link': request.data.get('calendar_web_link', ''),
        'calendar_provider': request.data.get('calendar_provider', ''),
        'calendar_sync_status': request.data.get('calendar_sync_status', ''),
        'calendar_last_synced_at': _parse_iso_datetime(request.data.get('calendar_last_synced_at')) if request.data.get('calendar_last_synced_at') else None,
        'calendly_event_uri': request.data.get('calendly_event_uri') or None,
        'calendly_invitee_uri': request.data.get('calendly_invitee_uri') or None,
        'created_by': request.user,
        'rep_id': rep_id,
    }
    calendly_event_type_uri = request.data.get('calendly_event_type_uri', '')
    if calendly_event_type_uri:
        create_kwargs['calendly_event_type_uri'] = calendly_event_type_uri

    try:
        booking = DemoBooking.objects.create(**create_kwargs)
    except Exception as exc:
        msg = str(exc)
        if 'calendly_event_type_uri' in msg and 'does not exist' in msg:
            return Response(
                {
                    'error': (
                        'Database migration required for Calendly demo fields. '
                        'Run: python manage.py migrate leads'
                    ),
                    'code': 'migration_required',
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response(
            {'error': f'Failed to create demo booking: {msg}'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    
    try:
        from apps.notifications.emitters import emit_notification_event
        emit_notification_event(
            workspace_id=workspace.id,
            event_type='demo_booking.created',
            payload={
                'booking_id': str(booking.id),
                'lead_name': booking.lead_name or '',
                'actor_id': str(request.user.id),
                'target_url': f'/events/{workspace.id}/demo-bookings/{booking.id}',
            },
        )
    except Exception:
        pass

    if booking.lead_id and booking.lead:
        apply_demo_engagement_to_lead(booking.lead, booking)

    if booking.lead_id:
        title = (booking.event_name or "").strip() or "Demo session"
        details = f"Demo scheduled: {title}"
        st = _fmt_dt(booking.start_time)
        et = _fmt_dt(booking.end_time)
        _log_demo_booking_lead_activity(
            booking,
            request.user,
            "demo_booking_created",
            details,
            changes={
                "booking_id": {"old": None, "new": str(booking.id)},
                "start_time": {"old": None, "new": st},
                "end_time": {"old": None, "new": et},
                "mode": {"old": None, "new": booking.mode or ""},
            },
        )

    auto_lead = maybe_auto_convert_demo_booking(booking, request.user)

    try:
        from apps.integrations.services.hubspot_service import sync_demo_booking_to_hubspot

        sync_demo_booking_to_hubspot(workspace, booking)
    except Exception:
        logger.exception("HubSpot demo meeting sync failed after create for booking %s", booking.id)

    payload = {
        'id': str(booking.id),
        'message': 'Booking created successfully',
    }
    if auto_lead:
        payload['lead_id'] = str(auto_lead.id)
        payload['auto_converted'] = True

    return Response(payload, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def demo_bookings_settings(request):
    """
    GET/PATCH workspace demo booking settings (stored on workspace.metadata.demo_bookings).
    Query/body: workspace_id
    PATCH body: { auto_convert_to_lead: bool }
    """
    wid = request.data.get("workspace_id") or request.query_params.get("workspace_id")
    workspace, err = _resolve_workspace_for_user(request.user, wid)
    if err:
        return _workspace_error_response(err)

    _require_demo_permission(
        request.user,
        workspace,
        'read' if request.method == 'GET' else 'edit',
    )

    if request.method == "GET":
        return Response(get_demo_bookings_settings(workspace))

    if "auto_convert_to_lead" not in request.data:
        return Response(
            {"error": "auto_convert_to_lead is required"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    updated = set_demo_bookings_settings(
        workspace,
        auto_convert_to_lead=bool(request.data.get("auto_convert_to_lead")),
    )
    return Response(updated)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def bulk_convert_to_lead(request):
    """
    Convert multiple demo bookings to leads.
    POST body: { workspace_id, booking_ids: [uuid, ...] }
    """
    wid = request.data.get("workspace_id")
    workspace, err = _resolve_workspace_for_user(request.user, wid)
    if err:
        return _workspace_error_response(err)

    _require_demo_permission(request.user, workspace, 'edit')

    raw_ids = request.data.get("booking_ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        return Response(
            {"error": "booking_ids must be a non-empty list"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    converted = []
    skipped = []
    failed = []

    for raw_id in raw_ids:
        bid = str(raw_id).strip()
        try:
            uuid_lib.UUID(bid)
        except ValueError:
            failed.append({"id": bid, "error": "invalid_id"})
            continue
        try:
            booking = DemoBooking.objects.get(id=bid, workspace=workspace)
        except DemoBooking.DoesNotExist:
            failed.append({"id": bid, "error": "not_found"})
            continue

        lead, conv_err = convert_demo_booking_to_lead(booking, request.user)
        if conv_err == "already_converted":
            skipped.append(
                {
                    "id": bid,
                    "reason": "already_converted",
                    "lead_id": str(booking.lead_id),
                }
            )
        elif conv_err:
            failed.append({"id": bid, "error": conv_err})
        else:
            converted.append({"booking_id": bid, "lead_id": str(lead.id)})

    return Response(
        {
            "message": f"Converted {len(converted)} booking(s) to lead(s)",
            "converted": converted,
            "skipped": skipped,
            "failed": failed,
        },
        status=status.HTTP_200_OK,
    )


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_demo_booking(request, booking_id):
    """
    Delete a demo booking.
    DELETE /api/v1/demo-bookings/:id/
    """
    workspace, err = _workspace_from_request(request)
    if err:
        return _workspace_error_response(err)

    _require_demo_permission(request.user, workspace, 'delete')
    
    try:
        booking = DemoBooking.objects.select_related(
            "lead", "rep", "created_by", "workspace"
        ).get(
            id=booking_id, workspace=workspace
        )
    except DemoBooking.DoesNotExist:
        return Response(
            {'error': 'Booking not found'},
            status=status.HTTP_404_NOT_FOUND
        )

    lead = booking.lead
    title = (booking.event_name or "").strip() or booking.lead_name or "Demo"
    details = f"Demo booking removed: {title}"
    changes = {"booking_id": {"old": str(booking.id), "new": None}}

    external_warnings: list[str] = []
    try:
        from apps.leads.services.demo_booking_external_sync import (
            sync_demo_booking_before_delete,
        )

        external_warnings = sync_demo_booking_before_delete(
            workspace, booking, request.user
        )
    except Exception:
        logger.exception(
            "External demo booking sync failed before delete for booking %s",
            booking.id,
        )

    # Delete the calendar event on the connected provider (Google / Microsoft)
    delete_demo_booking_from_calendar(booking, request.user, workspace)

    booking.delete()

    if lead:
        try:
            from apps.leads.models.activity import LeadActivity

            LeadActivity.objects.create(
                lead=lead,
                user=request.user,
                action="demo_booking_deleted",
                details=details[:2000],
                changes=changes,
            )
        except Exception:
            pass

    payload = {'message': 'Booking deleted successfully'}
    if external_warnings:
        payload['external_sync_warnings'] = external_warnings
    return Response(payload)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def convert_to_lead(request, booking_id):
    """
    Convert a demo booking to a lead.
    POST /api/v1/demo-bookings/:id/convert-to-lead/
    """
    wid = request.data.get("workspace_id") or request.query_params.get("workspace_id")
    workspace, err = _resolve_workspace_for_user(request.user, wid)
    if err:
        return _workspace_error_response(err)

    _require_demo_permission(request.user, workspace, 'edit')

    try:
        booking = DemoBooking.objects.get(id=booking_id, workspace=workspace)
    except DemoBooking.DoesNotExist:
        return Response({"error": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)

    lead, conv_err = convert_demo_booking_to_lead(booking, request.user)
    if conv_err == "already_converted":
        return Response(
            {
                "error": "This booking has already been converted to a lead",
                "lead_id": str(booking.lead_id),
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    if conv_err or not lead:
        return Response(
            {"error": conv_err or "Conversion failed"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    return Response(
        {
            "message": "Successfully converted demo booking to lead",
            "lead_id": str(lead.id),
            "lead_slug": lead.slug,
            "person_id": str(lead.person_id) if lead.person_id else None,
        },
        status=status.HTTP_201_CREATED,
    )

