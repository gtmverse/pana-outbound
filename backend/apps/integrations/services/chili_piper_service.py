"""Chili Piper connection operations: verify, catalog cache, lead routing and booking.

The API key lives only in Connection.credentials (Fernet-encrypted). Everything
returned from here is safe to serialize: no key, only `key_last4`.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import timedelta
from datetime import timezone as dt_timezone

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.integrations.models import AuthType, ChiliPiperRouting, Connection, ConnectionStatus
from apps.integrations.services.chili_piper_client import (
    ChiliPiperAuthError,
    ChiliPiperClient,
    ChiliPiperError,
)

logger = logging.getLogger(__name__)

PROVIDER_KEY = 'chili-piper'

ROUTER_SLUG_RE = re.compile(r'^[-0-9a-z_]+$')
UUID_RE = re.compile(r'^[0-9a-fA-F-]{36}$')

MAX_RAW_RESPONSE_BYTES = 8 * 1024
MAX_START_TIMES = 200
MAX_CACHED_ROUTERS = 200
MAX_CACHED_DATA_FIELDS = 500
DEFAULT_MEETING_MINUTES = 30

AUTH_ERROR_MESSAGE = 'Chili Piper rejected the API key (401). Reconnect with a valid key.'


class ChiliPiperNotConnected(Exception):
    pass


class ChiliPiperBookingError(Exception):
    """A booking request we refuse before (or instead of) calling Chili Piper."""

    def __init__(self, message: str, *, details: dict | None = None, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.details = details or {}
        self.status_code = status_code


# -- connection lifecycle ------------------------------------------------------


def get_connection(workspace_id) -> Connection | None:
    return (
        Connection.objects.filter(workspace_id=workspace_id, provider_key=PROVIDER_KEY)
        .order_by('-updated_at')
        .first()
    )


def get_active_connection(workspace_id) -> Connection:
    connection = get_connection(workspace_id)
    if connection is None or connection.status == ConnectionStatus.DISCONNECTED:
        raise ChiliPiperNotConnected('Chili Piper is not connected for this workspace.')
    if connection.status != ConnectionStatus.CONNECTED:
        raise ChiliPiperNotConnected(
            connection.last_error or 'The Chili Piper connection needs to be reconnected.'
        )
    return connection


def client_for(connection: Connection) -> ChiliPiperClient:
    api_key = (connection.credentials or {}).get('api_key') or ''
    if not api_key:
        mark_invalid(connection, 'Stored Chili Piper API key is missing or could not be decrypted. Reconnect.')
        raise ChiliPiperNotConnected('Stored Chili Piper API key is missing. Reconnect Chili Piper.')
    return ChiliPiperClient(api_key)


def mark_invalid(connection: Connection, message: str = AUTH_ERROR_MESSAGE) -> None:
    connection.status = ConnectionStatus.ERROR
    connection.last_error = message
    connection.save(update_fields=['status', 'last_error', 'updated_at'])


def mark_verified(connection: Connection) -> None:
    config = dict(connection.config or {})
    config['last_verified_at'] = timezone.now().isoformat()
    connection.config = config
    connection.last_error = ''
    connection.save(update_fields=['config', 'last_error', 'updated_at'])


def call(connection: Connection, fn, *args, **kwargs):
    """Run a client call; a 401 flips the connection to invalid before re-raising."""
    try:
        return fn(*args, **kwargs)
    except ChiliPiperAuthError:
        mark_invalid(connection)
        raise


def connect(workspace, user, api_key: str) -> tuple[Connection, list[str]]:
    """Validate the key with health ping, store it encrypted, cache routers + data fields.

    Raises ChiliPiperAuthError for a bad key and ChiliPiperError for anything else,
    before anything is saved. Returns (connection, catalog warnings).
    """
    api_key = (api_key or '').strip()
    ChiliPiperClient(api_key).health_ping()

    now = timezone.now().isoformat()
    existing = Connection.objects.filter(
        workspace=workspace, provider_key=PROVIDER_KEY, external_account_id=''
    ).first()
    config = {'key_last4': api_key[-4:], 'connected_at': now, 'last_verified_at': now}
    if existing and (existing.config or {}).get('settings'):
        config['settings'] = existing.config['settings']  # keep admin settings across reconnects
    connection, _created = Connection.objects.update_or_create(
        workspace=workspace,
        provider_key=PROVIDER_KEY,
        external_account_id='',
        defaults={
            'created_by': user,
            'auth_type': AuthType.API_KEY,
            'credentials': {'api_key': api_key},
            'config': config,
            'status': ConnectionStatus.CONNECTED,
            'last_error': '',
        },
    )
    warnings = refresh_catalog(connection)
    return connection, warnings


def disconnect(connection: Connection) -> None:
    """Wipe the key; status is set to disconnected by the platform disconnect view."""
    # Admin settings (default router, mappings) survive a reconnect; caches don't.
    dropped = ('routers', 'data_fields', 'user_slugs', 'user_lookup_error')
    config = {k: v for k, v in (connection.config or {}).items() if k not in dropped}
    connection.credentials = {}
    connection.config = config
    connection.last_error = ''
    connection.save(update_fields=['credentials', 'config', 'last_error', 'updated_at'])


def verify(connection: Connection) -> bool:
    """Health-ping a stored key. True if valid; False only when Chili Piper said 401."""
    try:
        client = client_for(connection)
    except ChiliPiperNotConnected:
        return False
    try:
        call(connection, client.health_ping)
    except ChiliPiperAuthError:
        return False
    mark_verified(connection)
    return True


# -- catalog (routers + data fields) -------------------------------------------


def refresh_catalog(connection: Connection) -> list[str]:
    """Fetch routers and data fields and cache slim copies in config.

    A 403 on either (key lacks concierge.read / data-field.read) does not fail the
    connection; it is reported as a warning and the previous cache is kept.
    """
    client = client_for(connection)
    config = dict(connection.config or {})
    warnings: list[str] = []
    errors: dict[str, str] = {}

    try:
        routers = call(connection, client.list_routers)
        config['routers'] = [slim_router(r) for r in routers[:MAX_CACHED_ROUTERS] if slim_router(r)]
        config['routers_fetched_at'] = timezone.now().isoformat()
    except ChiliPiperAuthError:
        raise
    except ChiliPiperError as exc:
        errors['routers'] = exc.message
        warnings.append(f'Could not load routers: {exc.message}')

    try:
        fields = call(connection, client.list_data_fields)
        config['data_fields'] = [
            slim_data_field(f) for f in fields[:MAX_CACHED_DATA_FIELDS] if slim_data_field(f)
        ]
        config['data_fields_fetched_at'] = timezone.now().isoformat()
    except ChiliPiperAuthError:
        raise
    except ChiliPiperError as exc:
        errors['data_fields'] = exc.message
        warnings.append(f'Could not load data fields: {exc.message}')

    config['catalog_errors'] = errors
    # Lead-owner email → Chili Piper slug matches are re-looked-up on next booking.
    config.pop('user_slugs', None)
    config.pop('user_profiles', None)
    connection.config = config
    connection.save(update_fields=['config', 'updated_at'])
    return warnings


def slim_router(item: dict) -> dict | None:
    if not isinstance(item, dict):
        return None
    router = item.get('router') if isinstance(item.get('router'), dict) else {}
    slug = router.get('slug')
    if not slug:
        return None
    form_fields = []
    for field in item.get('formFields') or []:
        if not isinstance(field, dict) or not field.get('reference'):
            continue
        requirement = field.get('requirement') or {}
        data_type, options = _type_and_options(field.get('fieldType'))
        form_fields.append({
            'reference': str(field['reference']),
            'label': str(field.get('label') or ''),
            'required': isinstance(requirement, dict) and requirement.get('type') == 'Required',
            'data_type': data_type,
            'options': options,
        })
    return {
        'id': router.get('id') or '',
        'name': router.get('name') or slug,
        'slug': slug,
        'accepts_routing': bool(router.get('acceptsRouting', True)),
        'workspace_id': item.get('workspaceId') or '',
        'form_fields': form_fields,
    }


def slim_data_field(item: dict) -> dict | None:
    if not isinstance(item, dict) or not item.get('reference'):
        return None
    data_type, options = _type_and_options(item.get('dataType'))
    return {
        'reference': str(item['reference']),
        'label': str(item.get('label') or ''),
        'object_type': str(item.get('objectType') or ''),
        'data_type': data_type,
        'options': options,
    }


def _type_and_options(data_type) -> tuple[str, list[str]]:
    """FieldDataType / DataFieldDataType → ("Picklist", ["A", "B"]); options only for select types."""
    if isinstance(data_type, dict):
        values = data_type.get('values')
        options = [str(v) for v in values] if isinstance(values, list) else []
        return str(data_type.get('type') or ''), options[:500]
    return str(data_type or ''), []


def cached_routers(connection: Connection) -> list[dict]:
    return list((connection.config or {}).get('routers') or [])


def find_router(connection: Connection, slug: str) -> dict | None:
    return next((r for r in cached_routers(connection) if r.get('slug') == slug), None)


def missing_required_fields(router: dict | None, form: dict[str, str]) -> list[dict]:
    if not router:
        return []
    return [
        {'reference': f['reference'], 'label': f.get('label') or f['reference']}
        for f in router.get('form_fields') or []
        if f.get('required') and not form.get(f['reference'])
    ]


# -- router people ---------------------------------------------------------------

MAX_DISTRIBUTION_PAGES = 20
DISTRIBUTION_PAGE_SIZE = 50


def _router_hosts(detail: dict) -> tuple[list[str], list[str], bool]:
    """(user ids, distribution ids, has hosts we can't list) across a router's Schedule paths.

    Owner-assign and assignment-table paths pick the rep from CRM data, so their
    people can't be known up front — they only set the third flag.
    """
    routing = detail.get('routing') if isinstance(detail.get('routing'), dict) else {}
    outcomes = [row.get('outcome') for row in routing.get('rows') or [] if isinstance(row, dict)]
    catch_all = routing.get('catchAll')
    if isinstance(catch_all, dict):
        outcomes.append(catch_all.get('outcome'))

    user_ids: list[str] = []
    distribution_ids: list[str] = []
    unlisted = False
    for outcome in outcomes:
        if not isinstance(outcome, dict):
            continue
        if outcome.get('type') == 'OwnerAssign':
            unlisted = True
        if outcome.get('type') != 'Schedule':
            continue
        assignments = [outcome] + [a for a in outcome.get('additionalAssignments') or [] if isinstance(a, dict)]
        for item in assignments:
            if item.get('userId'):
                user_ids.append(str(item['userId']))
            elif item.get('distributionId'):
                distribution_ids.append(str(item['distributionId']))
            elif item.get('ruleId') or item.get('type') == 'UseAssignmentTable':
                unlisted = True
    return list(dict.fromkeys(user_ids)), list(dict.fromkeys(distribution_ids)), unlisted


def _distribution_members(connection: Connection, client, wanted: list[str]) -> dict[str, list[str]]:
    """{distributionId: [userId with weight > 0]} for the wanted ids, paging the org's list."""
    found: dict[str, list[str]] = {}
    for page in range(MAX_DISTRIBUTION_PAGES):
        data = call(connection, client.list_distributions, page=page, page_size=DISTRIBUTION_PAGE_SIZE)
        results = [r for r in data.get('results') or [] if isinstance(r, dict)]
        for item in results:
            published = item.get('published') if isinstance(item.get('published'), dict) else {}
            dist_id = str(published.get('distributionId') or item.get('id') or '')
            if dist_id in wanted:
                weights = published.get('weights') if isinstance(published.get('weights'), dict) else {}
                found[dist_id] = [str(uid) for uid, weight in weights.items() if (weight or 0) > 0]
        if len(found) == len(wanted) or not results or (page + 1) * DISTRIBUTION_PAGE_SIZE >= (data.get('total') or 0):
            break
    return found


def router_people(connection: Connection, router_slug: str) -> dict:
    """The reps a router can book with: {people: [{user_id, name, bookable}], notes: [str]}.

    bookable is False when Chili Piper gave no user slug — routing can only be
    forced to a rep by slug (options.assignee).
    """
    from apps.integrations.services import chili_piper_settings as cp_settings

    router = find_router(connection, router_slug)
    if router is None or not router.get('id'):
        raise ChiliPiperBookingError(f'Unknown Chili Piper router "{router_slug}".')

    client = client_for(connection)
    detail = call(connection, client.get_router, router['id'])
    user_ids, distribution_ids, unlisted = _router_hosts(detail)
    notes: list[str] = []
    if distribution_ids:
        try:
            members = _distribution_members(connection, client, distribution_ids)
        except ChiliPiperAuthError:
            raise
        except ChiliPiperError as exc:
            members = {}
            notes.append(f'Could not load round-robin members: {exc.message}')
        for dist_id in distribution_ids:
            user_ids.extend(members.get(dist_id, []))
    if unlisted:
        notes.append('Some paths pick the rep from CRM ownership or an assignment table; those reps are not listed.')

    user_ids = list(dict.fromkeys(user_ids))
    profiles = cp_settings.resolve_user_profiles(connection, user_ids)
    people = [
        {'user_id': uid, 'name': profiles[uid]['name'], 'bookable': bool(profiles[uid].get('slug'))}
        for uid in user_ids
        if uid in profiles
    ]
    if len(people) < len(user_ids):
        notes.append('Some reps could not be named (the API key may lack user.read).')
    people.sort(key=lambda p: p['name'].lower())
    return {'people': people, 'notes': notes}


# -- routing / booking ---------------------------------------------------------


def route_lead(
    *,
    connection: Connection,
    lead,
    user,
    router_slug: str,
    interval: dict | None = None,
    form_overrides: dict | None = None,
    timezone_name: str = '',
    assignee_user_id: str = '',
) -> ChiliPiperRouting:
    """assignee_user_id: a rep picked from router_people — forces routing to them
    instead of the calendar-assignment setting."""
    if not ROUTER_SLUG_RE.match(router_slug or ''):
        raise ChiliPiperBookingError('router_slug must contain only lowercase letters, digits, - and _.')

    router = find_router(connection, router_slug)
    routers_known = bool((connection.config or {}).get('routers_fetched_at'))
    if router is None and routers_known:
        refresh_catalog(connection)
        router = find_router(connection, router_slug)
        if router is None:
            raise ChiliPiperBookingError(f'Unknown Chili Piper router "{router_slug}".')
    if router is not None and not router.get('accepts_routing', True):
        raise ChiliPiperBookingError(f'Chili Piper router "{router_slug}" is not active.')

    from apps.integrations.services import chili_piper_settings as cp_settings

    form = cp_settings.build_booking_form(connection, lead, router, form_overrides)
    if not form:
        raise ChiliPiperBookingError(
            'No lead fields could be mapped to Chili Piper fields. '
            'Check the field mappings in Chili Piper settings, or pass form_overrides.',
        )
    missing = missing_required_fields(router, form)
    if missing:
        raise ChiliPiperBookingError(
            'The router requires fields this lead does not have.',
            details={'missing_fields': missing},
        )

    options: dict = {}
    if lead.email:
        options['id'] = lead.email
    if timezone_name:
        options['timezone'] = timezone_name
    if assignee_user_id:
        profile = cp_settings.resolve_user_profiles(connection, [assignee_user_id]).get(assignee_user_id)
        if not profile or not profile.get('slug'):
            raise ChiliPiperBookingError('Chili Piper has no booking slug for that rep; pick another rep.')
        assigned_slug, assignment_note = profile['slug'], f'Booked with {profile["name"]}, picked in Pana.'
    else:
        assigned_slug, assignment_note = cp_settings.resolve_assignee(connection, lead)
    if assigned_slug:
        options['assignee'] = assigned_slug

    client = client_for(connection)
    response = call(
        connection,
        client.route_lead,
        router_slug,
        form,
        options=options or None,
        interval=interval,
    )
    route_id = str(response.get('routeId') or '')
    if not route_id:
        raise ChiliPiperError('Chili Piper did not return a routeId')

    scheduling = response.get('schedulingData') if isinstance(response.get('schedulingData'), dict) else {}
    start_times = [
        s['startTime'] for s in (scheduling.get('startTimes') or [])
        if isinstance(s, dict) and s.get('startTime')
    ][:MAX_START_TIMES]
    status = (
        ChiliPiperRouting.Status.SLOTS_OFFERED
        if interval and start_times
        else ChiliPiperRouting.Status.LINK_CREATED
    )

    return ChiliPiperRouting.objects.create(
        workspace_id=connection.workspace_id,
        connection=connection,
        lead=lead,
        created_by=user,
        router_slug=router_slug,
        route_id=route_id,
        assigned_user_slug=assigned_slug or '',
        assignment_note=assignment_note[:500],
        routing_link=str(response.get('routingLink') or response.get('url') or '')[:1000],
        status=status,
        scheduling_allowed=bool(response.get('schedulingAllowed')),
        start_times=start_times,
        duration=str(scheduling.get('duration') or '')[:64],
        raw_response=trim_routing_response(response, secret=(connection.credentials or {}).get('api_key', '')),
    )


def schedule_routing(
    *, connection: Connection, routing: ChiliPiperRouting, start_time: str, user, booking_fields: dict | None = None
):
    """Books one offered slot. booking_fields (event_name, notes, workspace_event) go on the DemoBooking."""
    requested = parse_datetime(start_time or '')
    if requested is None:
        raise ChiliPiperBookingError('start_time must be an ISO-8601 datetime.')
    matched = next(
        (s for s in routing.start_times or [] if _same_instant(parse_datetime(s), requested)),
        None,
    )
    if matched is None:
        raise ChiliPiperBookingError('start_time is not one of the start times Chili Piper offered.')

    # Claim the session so two clicks cannot book twice.
    claimed = ChiliPiperRouting.objects.filter(
        id=routing.id, status=ChiliPiperRouting.Status.SLOTS_OFFERED
    ).update(status=ChiliPiperRouting.Status.SCHEDULING, updated_at=timezone.now())
    if not claimed:
        raise ChiliPiperBookingError('This routing session is already booked or not bookable.', status_code=409)

    try:
        client = client_for(connection)
        response = call(connection, client.schedule, routing.route_id, matched)
    except ChiliPiperError as exc:
        if exc.status_code is None:
            # No HTTP answer (read timeout / reset): Chili Piper may have booked it.
            # Stay in SCHEDULING so a retry cannot double-book; check Chili Piper.
            logger.warning('Chili Piper schedule outcome unknown for route %s', routing.route_id)
            raise
        _release_claim(routing)
        raise
    except Exception:
        _release_claim(routing)
        raise

    meeting_id = str(response.get('meetingId') or '')
    start = parse_datetime(matched)
    with transaction.atomic():
        routing.refresh_from_db()
        routing.meeting_id = meeting_id or None
        routing.start_time = start
        routing.status = ChiliPiperRouting.Status.SCHEDULED
        routing.demo_booking = _create_demo_booking(routing, start, user, booking_fields or {})
        routing.save(update_fields=['meeting_id', 'start_time', 'status', 'demo_booking', 'updated_at'])
    return routing


def _release_claim(routing: ChiliPiperRouting) -> None:
    ChiliPiperRouting.objects.filter(
        id=routing.id, status=ChiliPiperRouting.Status.SCHEDULING
    ).update(status=ChiliPiperRouting.Status.SLOTS_OFFERED, updated_at=timezone.now())


def _booked_note(routing: ChiliPiperRouting) -> str:
    """e.g. 'Booked through Chili Piper with Arun Prakash (Demo Booking router).'

    The meeting id stays on the ChiliPiperRouting row — it means nothing to a rep.
    """
    config = (routing.connection.config or {}) if routing.connection_id else {}
    router = next(
        (r for r in config.get('routers') or [] if isinstance(r, dict) and r.get('slug') == routing.router_slug),
        None,
    )
    router_name = (router or {}).get('name') or routing.router_slug
    host = ''
    if routing.assigned_user_slug:
        host = next(
            (
                p.get('name', '')
                for p in (config.get('user_profiles') or {}).values()
                if isinstance(p, dict) and p.get('slug') == routing.assigned_user_slug
            ),
            '',
        )
    with_host = f' with {host}' if host else ''
    return f'Booked through Chili Piper{with_host} ({router_name} router).'


def _create_demo_booking(routing: ChiliPiperRouting, start, user, fields: dict):
    """Through the shared demo-create path, so the lead is promoted to Demo Booked,
    the activity is logged, the notification fires and HubSpot gets the meeting —
    the same as any other demo. No overlap check: Chili Piper has already booked it."""
    from apps.leads.services.demo_booking_create import create_demo_booking_for_lead

    lead = routing.lead
    if lead is None or not lead.email:
        return None
    booked_line = _booked_note(routing)
    user_notes = (fields.get('notes') or '').strip()
    workspace_event = fields.get('workspace_event')
    payload = {
        'start_time': start.isoformat(),
        'end_time': (start + parse_duration(routing.duration)).isoformat(),
        # routing_link is Chili Piper's booking page, not a join URL — the UI
        # renders meeting_link as "Join meeting", so leave it empty.
        'status': 'scheduled',
        'source': 'chili_piper',
        'mode': 'chili_piper',
        'event_name': (fields.get('event_name') or '').strip()[:255],
        'notes': f'{user_notes}\n\n{booked_line}' if user_notes else booked_line,
    }
    if workspace_event is not None:
        payload['workspace_event_id'] = str(workspace_event.id)
    return create_demo_booking_for_lead(
        workspace=routing.workspace,
        lead=lead,
        user=user,
        payload=payload,
        check_overlap=False,
    )


# -- helpers -------------------------------------------------------------------

_SCALA_DURATION_RE = re.compile(r'^\s*(\d+)\s*(second|minute|hour|day)s?\s*$', re.I)
_ISO_DURATION_RE = re.compile(r'^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$', re.I)


def parse_duration(value: str) -> timedelta:
    """Chili Piper durations come as "30 minutes" or ISO "PT30M"; default 30 min if unknown."""
    value = (value or '').strip()
    m = _SCALA_DURATION_RE.match(value)
    if m:
        amount, unit = int(m.group(1)), m.group(2).lower()
        return timedelta(**{f'{unit}s': amount})
    m = _ISO_DURATION_RE.match(value)
    if m and any(m.groups()):
        d, h, mi, s = (int(g or 0) for g in m.groups())
        return timedelta(days=d, hours=h, minutes=mi, seconds=s)
    return timedelta(minutes=DEFAULT_MEETING_MINUTES)


def _same_instant(a, b) -> bool:
    if a is None or b is None:
        return False
    if timezone.is_naive(a):
        a = timezone.make_aware(a, dt_timezone.utc)
    if timezone.is_naive(b):
        b = timezone.make_aware(b, dt_timezone.utc)
    return a == b


def trim_routing_response(response: dict, *, secret: str = '') -> dict:
    """Keep the routing response's useful identifiers, bounded in size and key-free."""
    keep = (
        'routeId', 'routingLink', 'distributionIds', 'assignments',
        'schedulingAllowed', 'timeoutInMS', 'timeoutRedirectUrl',
    )
    trimmed = {k: response[k] for k in keep if k in response}
    scheduling = response.get('schedulingData')
    if isinstance(scheduling, dict):
        trimmed['schedulingData'] = {
            'meetingTypeRef': scheduling.get('meetingTypeRef'),
            'duration': scheduling.get('duration'),
            'startTimesCount': len(scheduling.get('startTimes') or []),
            'failures': scheduling.get('failures'),
        }

    def size(obj) -> int:
        return len(json.dumps(obj, default=str))

    for droppable in ('schedulingData', 'assignments', 'distributionIds'):
        if size(trimmed) <= MAX_RAW_RESPONSE_BYTES:
            break
        trimmed.pop(droppable, None)
        trimmed['truncated'] = True

    if secret and secret in json.dumps(trimmed, default=str):
        trimmed = json.loads(json.dumps(trimmed, default=str).replace(secret, '***'))
    return trimmed
