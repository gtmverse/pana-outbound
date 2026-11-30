"""Admin-configurable Chili Piper settings, stored in Connection.config['settings'].

    default_router_slug   router the book dialog pre-selects ('' = none)
    calendar_assignment   'chili_piper_routing' | 'lead_owner'
    field_mappings        [{source, target}] or None (None = DEFAULT_FIELD_MAPPINGS)
    static_mappings       [{target, value}]

Targets are a router's formFields, or the tenant's data fields when the router has
none. Dropdown-type Chili Piper fields (they carry `options`) can only take a static
value that is one of those options — a free-text lead field would not match.
"""

from __future__ import annotations

import logging
from types import SimpleNamespace

from django.db import transaction
from django.utils import timezone

from apps.integrations.models import Connection
from apps.integrations.services import chili_piper_service as service
from apps.integrations.services.chili_piper_client import (
    ChiliPiperAuthError,
    ChiliPiperError,
    ChiliPiperPermissionError,
)

logger = logging.getLogger(__name__)

CALENDAR_ROUTING = 'chili_piper_routing'
CALENDAR_LEAD_OWNER = 'lead_owner'
CALENDAR_ASSIGNMENTS = (CALENDAR_ROUTING, CALENDAR_LEAD_OWNER)

CUSTOM_PREFIX = 'custom:'
SOURCE_FIELDS: tuple[tuple[str, str], ...] = (
    ('email', 'Email'),
    ('first_name', 'First name'),
    ('last_name', 'Last name'),
    ('phone', 'Phone'),
    ('company', 'Company'),
    ('job_title', 'Job title'),
    ('linkedin_url', 'LinkedIn URL'),
    ('city', 'City'),
    ('country', 'Country'),
    ('website', 'Website'),
)

# The mapping used before settings existed. Every target was confirmed against a
# real tenant's data-fields/list (2026-10-17) — phone is plain `Phone`.
DEFAULT_FIELD_MAPPINGS: tuple[tuple[str, str], ...] = (
    ('email', 'PersonEmail'),
    ('first_name', 'PersonFirstName'),
    ('last_name', 'PersonLastName'),
    ('phone', 'Phone'),
    ('company', 'CompanyName'),
    ('job_title', 'PersonJobTitle'),
    ('linkedin_url', 'PersonLinkedIn'),
    ('city', 'PersonCity'),
    ('country', 'PersonCountry'),
    ('website', 'CompanyWebsite'),
)

SELECT_DATA_TYPES = {'Picklist', 'RadioButton', 'Checkbox'}
MAX_MAPPINGS = 100
MAX_STATIC_VALUE_LENGTH = 255
MAX_CACHED_USER_SLUGS = 500
MAX_CACHED_USER_PROFILES = 500
MAX_PROFILE_LOOKUPS = 50  # user/read calls per request

USER_READ_WARNING = (
    'The Chili Piper API key lacks the user.read permission, so meetings cannot be put on '
    "the lead owner's calendar. Chili Piper routing decides instead."
)


class SettingsValidationError(Exception):
    def __init__(self, errors: list[str]):
        super().__init__('; '.join(errors))
        self.errors = errors


# -- stored settings ---------------------------------------------------------------


def stored_settings(connection: Connection) -> dict:
    raw = (connection.config or {}).get('settings') or {}
    field_mappings = raw.get('field_mappings')
    return {
        'default_router_slug': str(raw.get('default_router_slug') or ''),
        'calendar_assignment': raw.get('calendar_assignment') if raw.get('calendar_assignment') in CALENDAR_ASSIGNMENTS else CALENDAR_ROUTING,
        'field_mappings': list(field_mappings) if isinstance(field_mappings, list) else None,
        'static_mappings': list(raw.get('static_mappings') or []),
    }


def _update_config(connection: Connection, mutate) -> None:
    """Read-modify-write Connection.config under a row lock so concurrent writers don't clobber."""
    with transaction.atomic():
        locked = Connection.objects.select_for_update().get(pk=connection.pk)
        config = dict(locked.config or {})
        mutate(config)
        locked.config = config
        locked.save(update_fields=['config', 'updated_at'])
    connection.config = config


# -- fields ----------------------------------------------------------------------


def source_fields(workspace_id) -> list[dict]:
    from apps.custom_fields.models import CustomField

    fields = [{'key': key, 'label': label, 'kind': 'lead'} for key, label in SOURCE_FIELDS]
    for cf in CustomField.objects.filter(
        workspace_id=workspace_id, category='lead', is_active=True
    ).order_by('order', 'label'):
        fields.append({'key': f'{CUSTOM_PREFIX}{cf.name}', 'label': cf.label, 'kind': 'custom'})
    return fields


def is_select(field: dict) -> bool:
    return bool(field.get('options')) or field.get('data_type') in SELECT_DATA_TYPES


def target_fields(connection: Connection, router: dict | None) -> list[dict]:
    """The router's form fields, or every cached Person/Company data field if it has none."""
    if router and router.get('form_fields'):
        items, origin = router['form_fields'], 'router'
    else:
        items = [
            f for f in (connection.config or {}).get('data_fields') or []
            if not str(f.get('object_type') or '').startswith('Deanonymized')
        ]
        origin = 'data_fields'
    return [
        {
            'reference': f['reference'],
            'label': f.get('label') or f['reference'],
            'required': bool(f.get('required')),
            'data_type': f.get('data_type') or '',
            'options': list(f.get('options') or []),
            'select': is_select(f),
            'origin': origin,
        }
        for f in items
        if f.get('reference')
    ]


def default_field_mappings(targets: list[dict]) -> list[dict]:
    usable = {t['reference'] for t in targets if not t['select']}
    return [{'source': s, 'target': t} for s, t in DEFAULT_FIELD_MAPPINGS if t in usable]


def effective_field_mappings(settings: dict, targets: list[dict]) -> list[dict]:
    """Saved mappings (or the defaults) restricted to fields this router actually has."""
    if settings['field_mappings'] is None:
        return default_field_mappings(targets)
    usable = {t['reference'] for t in targets if not t['select']}
    return [m for m in settings['field_mappings'] if m.get('target') in usable]


def effective_static_mappings(settings: dict, targets: list[dict]) -> list[dict]:
    refs = {t['reference'] for t in targets}
    return [m for m in settings['static_mappings'] if m.get('target') in refs]


def fields_not_on_router(connection: Connection, router: dict | None) -> list[dict]:
    """Default lead fields the account has but this router's form doesn't collect.

    Only router form fields are sent: the spec does not say whether extra `form`
    keys are rejected, ignored or passed to the CRM (RoutingRequestBody.form), so
    the admin is told what to add to the router in Chili Piper instead.
    """
    if not router or not router.get('form_fields'):
        return []
    on_router = {f['reference'] for f in router['form_fields']}
    data_fields = {
        f['reference']: f.get('label') or f['reference']
        for f in (connection.config or {}).get('data_fields') or []
    }
    return [
        {'reference': target, 'label': data_fields[target]}
        for _source, target in DEFAULT_FIELD_MAPPINGS
        if target in data_fields and target not in on_router
    ]


def unmapped_required(targets: list[dict], field_mappings: list[dict], static_mappings: list[dict]) -> list[dict]:
    mapped = {m['target'] for m in field_mappings} | {m['target'] for m in static_mappings}
    return [
        {'reference': t['reference'], 'label': t['label']}
        for t in targets
        if t['required'] and t['reference'] not in mapped
    ]


# -- lead → form -----------------------------------------------------------------


def lead_value(lead, source: str) -> str:
    if source.startswith(CUSTOM_PREFIX):
        value = (getattr(lead, 'custom_fields_data', None) or {}).get(source[len(CUSTOM_PREFIX):])
        if value is None:
            return ''
        if isinstance(value, bool):
            return 'true' if value else 'false'
        if isinstance(value, (list, tuple)):
            return ', '.join(str(v) for v in value if v not in (None, ''))
        return str(value).strip()
    return str(getattr(lead, source, '') or '').strip()


def build_booking_form(connection: Connection, lead, router: dict | None, overrides: dict | None = None) -> dict[str, str]:
    """Static mappings, then field mappings, then per-booking overrides (overrides win)."""
    settings = stored_settings(connection)
    targets = target_fields(connection, router)
    form: dict[str, str] = {}
    for m in effective_static_mappings(settings, targets):
        form[m['target']] = str(m['value'])
    for m in effective_field_mappings(settings, targets):
        value = lead_value(lead, m['source'])
        if value:
            form[m['target']] = value
    for key, value in (overrides or {}).items():
        if value is None or value == '':
            continue
        form[str(key)] = str(value)
    return form


# -- validation + save -------------------------------------------------------------


def save_settings(connection: Connection, payload: dict, *, actor) -> tuple[dict, list[str]]:
    """Validate an admin's PUT and store it. Returns (stored settings, warnings).

    Changing default_router_slug resets field_mappings to that router's defaults
    (each router has its own form fields) and drops static mappings it can't take.
    """
    current = stored_settings(connection)
    errors: list[str] = []
    warnings: list[str] = []

    router_slug = str(payload.get('default_router_slug', current['default_router_slug']) or '').strip()
    router = None
    if router_slug:
        if not service.ROUTER_SLUG_RE.match(router_slug):
            errors.append('default_router_slug is not a valid router slug.')
        else:
            router = service.find_router(connection, router_slug)
            if router is None:
                errors.append(f'Unknown router "{router_slug}". Refresh routers and pick one from the list.')

    calendar = payload.get('calendar_assignment', current['calendar_assignment'])
    if calendar not in CALENDAR_ASSIGNMENTS:
        errors.append(f'calendar_assignment must be one of: {", ".join(CALENDAR_ASSIGNMENTS)}.')
    if errors:
        raise SettingsValidationError(errors)

    targets = target_fields(connection, router)
    by_ref = {t['reference']: t for t in targets}
    router_changed = router_slug != current['default_router_slug']

    if router_changed:
        field_mappings = default_field_mappings(targets)
        static_in = payload.get('static_mappings', current['static_mappings'])
        static_in = static_in if isinstance(static_in, list) else []
        static_mappings = [m for m in static_in if isinstance(m, dict) and m.get('target') in by_ref]
        warnings.append('Routing link changed: field mappings were reset to the defaults for this router.')
        dropped = len(static_in) - len(static_mappings)
        if dropped:
            warnings.append(f'{dropped} static mapping(s) removed: their field is not on this router.')
    else:
        field_mappings = payload.get('field_mappings', current['field_mappings'])
        if field_mappings is None:
            field_mappings = default_field_mappings(targets)
        static_mappings = payload.get('static_mappings', current['static_mappings'])

    field_mappings, static_mappings = _validate_mappings(
        connection, field_mappings, static_mappings, by_ref, errors
    )
    if errors:
        raise SettingsValidationError(errors)

    stored = {
        'default_router_slug': router_slug,
        'calendar_assignment': calendar,
        'field_mappings': field_mappings,
        'static_mappings': static_mappings,
        'updated_at': timezone.now().isoformat(),
        'updated_by_id': str(actor.id) if actor else None,
    }
    _update_config(connection, lambda config: config.__setitem__('settings', stored))

    missing = unmapped_required(targets, field_mappings, static_mappings)
    if missing:
        warnings.append(
            'Required Chili Piper fields are not mapped: '
            + ', '.join(m['label'] for m in missing)
            + '. Bookings will ask for them.'
        )
    if calendar == CALENDAR_LEAD_OWNER:
        warning = probe_user_lookup(connection, getattr(actor, 'email', '') or '')
        if warning:
            warnings.append(warning)
    return stored_settings(connection), warnings


def _validate_mappings(connection, field_mappings, static_mappings, by_ref, errors):
    if not isinstance(field_mappings, list) or not isinstance(static_mappings, list):
        errors.append('field_mappings and static_mappings must be lists.')
        return [], []
    if len(field_mappings) + len(static_mappings) > MAX_MAPPINGS:
        errors.append(f'At most {MAX_MAPPINGS} mappings are allowed.')
        return [], []

    sources = {f['key'] for f in source_fields(connection.workspace_id)}
    seen: set[str] = set()
    clean_fields, clean_static = [], []

    for i, row in enumerate(field_mappings, start=1):
        source = str((row or {}).get('source') or '').strip() if isinstance(row, dict) else ''
        target = str((row or {}).get('target') or '').strip() if isinstance(row, dict) else ''
        field = by_ref.get(target)
        if source not in sources:
            errors.append(f'Field mapping {i}: unknown Pana Outbound field "{source}".')
        elif field is None:
            errors.append(f'Field mapping {i}: "{target}" is not a field of the selected router.')
        elif field['select']:
            errors.append(
                f'Field mapping {i}: "{field["label"]}" is a dropdown in Chili Piper; '
                'use a static mapping with one of its options instead.'
            )
        elif target in seen:
            errors.append(f'Field mapping {i}: "{field["label"]}" is mapped more than once.')
        else:
            seen.add(target)
            clean_fields.append({'source': source, 'target': target})

    for i, row in enumerate(static_mappings, start=1):
        target = str((row or {}).get('target') or '').strip() if isinstance(row, dict) else ''
        value = (row or {}).get('value') if isinstance(row, dict) else None
        value = '' if value is None else str(value).strip()
        field = by_ref.get(target)
        if field is None:
            errors.append(f'Static mapping {i}: "{target}" is not a field of the selected router.')
        elif target in seen:
            errors.append(f'Static mapping {i}: "{field["label"]}" is mapped more than once.')
        elif not value:
            errors.append(f'Static mapping {i}: "{field["label"]}" needs a value.')
        elif len(value) > MAX_STATIC_VALUE_LENGTH:
            errors.append(f'Static mapping {i}: value is longer than {MAX_STATIC_VALUE_LENGTH} characters.')
        elif field['select'] and not field['options']:
            errors.append(
                f'Static mapping {i}: "{field["label"]}" is a dropdown whose options are not loaded. '
                'Refresh routers first.'
            )
        elif field['select'] and value not in field['options']:
            errors.append(
                f'Static mapping {i}: "{value}" is not an option of "{field["label"]}" '
                f'({", ".join(field["options"][:10])}).'
            )
        else:
            seen.add(target)
            clean_static.append({'target': target, 'value': value})
    return clean_fields, clean_static


# -- lead owner → Chili Piper user ---------------------------------------------------


def lead_owner(lead):
    return getattr(lead, 'assigned_to', None) or getattr(lead, 'captured_by', None)


def resolve_assignee(connection: Connection, lead) -> tuple[str | None, str]:
    """(slug to force via options.assignee, note). Never raises except on a 401."""
    if stored_settings(connection)['calendar_assignment'] != CALENDAR_LEAD_OWNER:
        return None, ''
    owner = lead_owner(lead)
    email = (getattr(owner, 'email', '') or '').strip()
    if not email:
        return None, 'Lead has no owner with an email; Chili Piper routing decided.'
    return lookup_user_slug(connection, email)


def lookup_user_slug(connection: Connection, email: str) -> tuple[str | None, str]:
    key = email.lower()
    cached = ((connection.config or {}).get('user_slugs') or {}).get(key)
    if cached is not None:
        return _slug_result(email, cached)

    client = service.client_for(connection)
    try:
        users = service.call(connection, client.find_users, email)
    except ChiliPiperAuthError:
        raise
    except ChiliPiperPermissionError:
        _update_config(connection, lambda c: c.__setitem__('user_lookup_error', USER_READ_WARNING))
        return None, 'API key lacks user.read; Chili Piper routing decided.'
    except ChiliPiperError as exc:
        logger.warning('Chili Piper user lookup failed: %s', exc.message)
        return None, f'Could not look up the lead owner in Chili Piper ({exc.message}); routing decided.'

    match = next(
        (u for u in users if isinstance(u, dict) and str(u.get('email') or '').lower() == key),
        None,
    )
    entry = {
        'found': match is not None,
        'slug': str((match or {}).get('slug') or ''),
        'checked_at': timezone.now().isoformat(),
    }

    def remember(config):
        slugs = dict(config.get('user_slugs') or {})
        if len(slugs) >= MAX_CACHED_USER_SLUGS:
            slugs.pop(next(iter(slugs)))
        slugs[key] = entry
        config['user_slugs'] = slugs
        config.pop('user_lookup_error', None)

    _update_config(connection, remember)
    return _slug_result(email, entry)


def _slug_result(email: str, entry: dict) -> tuple[str | None, str]:
    if entry.get('slug'):
        return entry['slug'], f'Booked on the lead owner\'s calendar ({email}).'
    if entry.get('found'):
        return None, f'Chili Piper user {email} has no booking slug; routing decided.'
    return None, f'No Chili Piper user with email {email}; routing decided.'


def resolve_user_profiles(connection: Connection, user_ids: list[str]) -> dict[str, dict]:
    """{userId: {name, slug}} from config['user_profiles'], else GET user/read.

    Unnamed users are left out. A 401/403/outage stops the lookups and returns
    what is known — callers show the rest without names.
    """
    cache = (connection.config or {}).get('user_profiles') or {}
    profiles = {uid: cache[uid] for uid in user_ids if isinstance(cache.get(uid), dict)}
    missing = [uid for uid in user_ids if uid not in profiles][:MAX_PROFILE_LOOKUPS]
    if not missing:
        return profiles

    client = service.client_for(connection)
    fetched = {}
    for user_id in missing:
        try:
            user = service.call(connection, client.read_user, user_id)
        except ChiliPiperAuthError:
            raise
        except ChiliPiperError as exc:
            logger.warning('Chili Piper user lookup failed: %s', exc.message)
            if exc.status_code in (400, 404):
                continue  # this one user is gone; the rest may still resolve
            break
        name = str(user.get('name') or '').strip()
        if name:
            fetched[user_id] = {'name': name[:255], 'slug': str(user.get('slug') or '')[:255]}

    if fetched:
        def remember(config):
            cached = dict(config.get('user_profiles') or {})
            for user_id, profile in fetched.items():
                if len(cached) >= MAX_CACHED_USER_PROFILES:
                    cached.pop(next(iter(cached)))
                cached[user_id] = profile
            config['user_profiles'] = cached

        _update_config(connection, remember)
    return {**profiles, **fetched}


def probe_user_lookup(connection: Connection, email: str) -> str:
    """Check user.read once (on save / test). Returns a warning, or '' if lookups work."""
    if not email:
        return ''
    client = service.client_for(connection)
    try:
        service.call(connection, client.find_users, email)
    except ChiliPiperAuthError:
        raise
    except ChiliPiperPermissionError:
        _update_config(connection, lambda c: c.__setitem__('user_lookup_error', USER_READ_WARNING))
        return USER_READ_WARNING
    except ChiliPiperError as exc:
        return f'Could not check the user.read permission: {exc.message}'
    _update_config(connection, lambda c: c.pop('user_lookup_error', None))
    return ''


# -- config page payload -------------------------------------------------------------


def config_payload(connection: Connection, *, preview_router_slug: str | None = None) -> dict:
    """Everything the config page renders. `preview_router_slug` shows what a router
    switch would look like (defaults for that router) without saving."""
    settings = stored_settings(connection)
    slug = preview_router_slug if preview_router_slug is not None else settings['default_router_slug']
    router = service.find_router(connection, slug) if slug else None
    targets = target_fields(connection, router)
    previewing = preview_router_slug is not None and preview_router_slug != settings['default_router_slug']

    if previewing:
        field_mappings = default_field_mappings(targets)
    else:
        field_mappings = effective_field_mappings(settings, targets)
    static_mappings = effective_static_mappings(settings, targets)

    config = connection.config or {}
    return {
        'settings': {
            'default_router_slug': slug or '',
            'calendar_assignment': settings['calendar_assignment'],
            'field_mappings': field_mappings,
            'static_mappings': static_mappings,
            'using_default_mappings': previewing or settings['field_mappings'] is None,
        },
        'saved_router_slug': settings['default_router_slug'],
        'router': (
            {'slug': router['slug'], 'name': router['name'], 'has_form_fields': bool(router.get('form_fields'))}
            if router else None
        ),
        'routers': [
            {'slug': r['slug'], 'name': r['name'], 'accepts_routing': r.get('accepts_routing', True)}
            for r in service.cached_routers(connection)
        ],
        'source_fields': source_fields(connection.workspace_id),
        'target_fields': targets,
        'unmapped_required': unmapped_required(targets, field_mappings, static_mappings),
        'fields_not_on_router': fields_not_on_router(connection, router),
        'options_missing': any(t['select'] and not t['options'] for t in targets),
        'calendar_assignment_options': [
            {'value': CALENDAR_ROUTING, 'label': 'Chili Piper routing decides', 'requires_permission': None},
            {'value': CALENDAR_LEAD_OWNER, 'label': "Lead owner's calendar", 'requires_permission': 'user.read'},
        ],
        'user_lookup_error': config.get('user_lookup_error') or None,
        'routers_fetched_at': config.get('routers_fetched_at'),
        'catalog_errors': config.get('catalog_errors') or {},
    }


# -- "Test integration" ----------------------------------------------------------------


def run_test(connection: Connection, actor, *, live: bool, email: str = '', router_slug: str = '') -> dict:
    """Ping, then preview the form a lead would send. With live=True, also route a test
    lead (no interval) and return the booking link — nothing is booked or saved."""
    client = service.client_for(connection)
    service.call(connection, client.health_ping)
    service.mark_verified(connection)

    settings = stored_settings(connection)
    slug = (router_slug or settings['default_router_slug']).strip()
    router = service.find_router(connection, slug) if slug else None
    if slug and router is None:
        raise service.ChiliPiperBookingError(f'Unknown router "{slug}". Refresh routers first.')

    sample = SimpleNamespace(
        email=email or 'test.lead@example.com',
        first_name='Test',
        last_name='Lead',
        phone='',
        company='Pana Outbound test',
        job_title='',
        linkedin_url='',
        city='',
        country='',
        website='',
        custom_fields_data={},
        assigned_to=actor,
        captured_by=actor,
    )
    form = build_booking_form(connection, sample, router)
    missing = service.missing_required_fields(router, form)
    slug_for_owner, assignment_note = resolve_assignee(connection, sample)

    result = {
        'ping': 'ok',
        'router_slug': slug or None,
        'form': form,
        'missing_required': missing,
        'assignment': {
            'mode': settings['calendar_assignment'],
            'assignee_slug': slug_for_owner,
            'note': assignment_note,
        },
        'live': None,
    }
    if not live:
        return result

    if not router:
        raise service.ChiliPiperBookingError('Pick a routing link before sending a live test.')
    if not email:
        raise service.ChiliPiperBookingError('Enter an email address for the live test lead.')
    if missing:
        raise service.ChiliPiperBookingError(
            'The router requires fields that are not mapped.', details={'missing_fields': missing}
        )

    options = {'id': email}
    if slug_for_owner:
        options['assignee'] = slug_for_owner
    response = service.call(connection, client.route_lead, slug, form, options=options)
    result['live'] = {
        'routing_link': str(response.get('routingLink') or response.get('url') or ''),
        'route_id': str(response.get('routeId') or ''),
        'scheduling_allowed': bool(response.get('schedulingAllowed')),
    }
    return result
