"""Chili Piper integration — all HTTP mocked at requests.Session.request."""

import json
from datetime import timedelta
from unittest.mock import MagicMock, patch

import requests
from django.contrib.auth import get_user_model
from django.db import connection as db_connection
from django.test import SimpleTestCase, TestCase
from django.utils.dateparse import parse_datetime
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, ChiliPiperRouting, Connection, ConnectionStatus
from apps.integrations.providers.registry import get_registry
from apps.integrations.services import chili_piper_service as service
from apps.integrations.services.chili_piper_client import (
    ChiliPiperAuthError,
    ChiliPiperClient,
    ChiliPiperError,
    ChiliPiperPermissionError,
    ChiliPiperUnavailable,
)
from apps.events.models import Event
from apps.integrations.tasks import verify_chili_piper_connections
from apps.leads.models import DemoBooking, Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

API_KEY = 'cp_live_SECRETKEY_abcd1234'
ROUTE_ID = '11111111-2222-4333-8444-555555555555'
MEETING_ID = '99999999-8888-4777-8666-555555555555'
SLOT_1 = '2026-10-20T10:00:00Z'
SLOT_2 = '2026-10-20T10:30:00Z'

ROUTERS = {
    'routers': [
        {
            'router': {
                'id': 'r-1', 'name': 'Inbound demo', 'slug': 'inbound-demo',
                'acceptsRouting': True, 'formMapping': {}, 'routing': {}, 'meta': {},
            },
            'formFields': [
                {'reference': 'PersonEmail', 'label': 'Email', 'requirement': {'type': 'Required'}, 'order': 0},
                {'reference': 'PersonFirstName', 'label': 'First name', 'requirement': {'type': 'Optional'}, 'order': 1},
            ],
            'workspaceId': 'cp-ws-1',
        },
        {
            'router': {
                'id': 'r-2', 'name': 'Strict', 'slug': 'strict',
                'acceptsRouting': True, 'formMapping': {}, 'routing': {}, 'meta': {},
            },
            'formFields': [
                {'reference': 'PersonEmail', 'label': 'Email', 'requirement': {'type': 'Required'}, 'order': 0},
                {'reference': 'f0e1-custom-uuid', 'label': 'Budget', 'requirement': {'type': 'Required'}, 'order': 1},
            ],
            'workspaceId': 'cp-ws-1',
        },
        {
            # Third-party webform router: no Chili form fields → targets fall back to data fields.
            'router': {
                'id': 'r-3', 'name': 'Website form', 'slug': 'website-form',
                'acceptsRouting': True, 'formMapping': {}, 'routing': {}, 'meta': {},
            },
            'formFields': [],
            'workspaceId': 'cp-ws-1',
        },
    ]
}
# Real reference names from a live tenant's data-fields/list (2026-10-17).
DATA_FIELDS = [
    {'reference': 'PersonEmail', 'objectType': 'Person', 'label': 'Email', 'dataType': {'type': 'Email'}},
    {'reference': 'PersonFirstName', 'objectType': 'Person', 'label': 'First Name', 'dataType': {'type': 'ShortText'}},
    {'reference': 'PersonLastName', 'objectType': 'Person', 'label': 'Last Name', 'dataType': {'type': 'ShortText'}},
    {'reference': 'Phone', 'objectType': 'Person', 'label': 'Phone', 'dataType': {'type': 'Phone'}},
    {'reference': 'CompanyName', 'objectType': 'Company', 'label': 'Company Name', 'dataType': {'type': 'ShortText'}},
    # Deliberately no PersonJobTitle: the lead's job title must not be sent.
]


def fake_response(status=200, body=None, text=None, headers=None):
    resp = MagicMock()
    resp.status_code = status
    resp.headers = headers or {}
    if body is not None:
        raw = json.dumps(body)
        resp.json.return_value = body
    else:
        raw = text or ''
        resp.json.side_effect = ValueError('not json')
    resp.text = raw
    resp.content = raw.encode()
    return resp


class FakeChiliPiper:
    """Route mocked requests by (method, path suffix); each route holds a queue of responses."""

    def __init__(self):
        self.routes: dict[tuple[str, str], list] = {}
        self.calls: list[dict] = []

    def on(self, method, path, *responses):
        self.routes.setdefault((method, path), []).extend(responses)
        return self

    def __call__(self, method, url, headers=None, json=None, timeout=None, params=None):
        self.calls.append({'method': method, 'url': url, 'headers': headers, 'json': json, 'params': params})
        for (m, path), queue in self.routes.items():
            if m == method and url.endswith(path):
                item = queue.pop(0) if len(queue) > 1 else queue[0]
                if isinstance(item, Exception):
                    raise item
                return item
        raise AssertionError(f'Unexpected Chili Piper call {method} {url}')

    def calls_to(self, path):
        return [c for c in self.calls if c['url'].endswith(path)]


def healthy_api():
    return (
        FakeChiliPiper()
        .on('GET', '/v1/org/health/ping', fake_response(200, text='ok'))
        .on('POST', '/v1/org/concierge/routers/concierge/list', fake_response(200, ROUTERS))
        .on('GET', '/v1/org/data-fields/list', fake_response(200, DATA_FIELDS))
    )


def patch_http(fake):
    return patch.object(requests.Session, 'request', side_effect=fake)


@patch('apps.integrations.services.chili_piper_client.time.sleep')
class ChiliPiperClientTests(SimpleTestCase):
    def test_bearer_header_and_key_not_in_url(self, _sleep):
        fake = healthy_api()
        with patch_http(fake):
            self.assertTrue(ChiliPiperClient(API_KEY).health_ping())
        call = fake.calls[0]
        self.assertEqual(call['headers']['Authorization'], f'Bearer {API_KEY}')
        self.assertNotIn(API_KEY, call['url'])
        self.assertEqual(call['url'], 'https://fire.chilipiper.com/api/fire-edge/v1/org/health/ping')

    def test_read_retries_on_5xx_then_succeeds(self, sleep):
        fake = FakeChiliPiper().on(
            'GET', '/v1/org/health/ping',
            fake_response(503, {'errorCode': 'x', 'errorMessage': 'down'}),
            fake_response(200, text='ok'),
        )
        with patch_http(fake):
            ChiliPiperClient(API_KEY).health_ping()
        self.assertEqual(len(fake.calls), 2)
        sleep.assert_called_once()

    def test_429_honours_retry_after_capped(self, sleep):
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/inbound-demo/rest',
            fake_response(429, {'errorCode': 'rate', 'errorMessage': 'slow'}, headers={'Retry-After': '60'}),
            fake_response(200, {'routeId': ROUTE_ID, 'routingLink': 'https://x', 'url': 'https://x', 'schedulingAllowed': False}),
        )
        with patch_http(fake):
            ChiliPiperClient(API_KEY).route_lead('inbound-demo', {'PersonEmail': 'a@b.co'})
        self.assertEqual(len(fake.calls), 2)
        sleep.assert_called_once_with(10)

    def test_mutating_call_not_retried_on_5xx(self, sleep):
        fake = FakeChiliPiper().on(
            'POST', f'/v1/org/concierge/routing/{ROUTE_ID}/schedule-simple',
            fake_response(500, {'errorCode': 'boom', 'errorMessage': 'boom'}),
        )
        with patch_http(fake), self.assertRaises(ChiliPiperUnavailable):
            ChiliPiperClient(API_KEY).schedule(ROUTE_ID, SLOT_1)
        self.assertEqual(len(fake.calls), 1)
        sleep.assert_not_called()

    def test_mutating_call_retried_on_connect_timeout(self, _sleep):
        fake = FakeChiliPiper().on(
            'POST', f'/v1/org/concierge/routing/{ROUTE_ID}/schedule-simple',
            requests.ConnectTimeout('no route'),
            fake_response(200, {'meetingId': MEETING_ID}),
        )
        with patch_http(fake):
            result = ChiliPiperClient(API_KEY).schedule(ROUTE_ID, SLOT_1)
        self.assertEqual(result['meetingId'], MEETING_ID)

    def test_mutating_call_not_retried_on_read_timeout(self, _sleep):
        fake = FakeChiliPiper().on(
            'POST', f'/v1/org/concierge/routing/{ROUTE_ID}/schedule-simple',
            requests.ReadTimeout('slow'),
        )
        with patch_http(fake), self.assertRaises(ChiliPiperUnavailable) as ctx:
            ChiliPiperClient(API_KEY).schedule(ROUTE_ID, SLOT_1)
        self.assertIsNone(ctx.exception.status_code)
        self.assertEqual(len(fake.calls), 1)

    def test_401_and_403_map_to_distinct_errors_without_leaking_key(self, _sleep):
        fake = FakeChiliPiper().on(
            'GET', '/v1/org/health/ping',
            fake_response(401, {'errorCode': 'unauthorized', 'errorMessage': f'bad key {API_KEY}'}),
        ).on(
            'GET', '/v1/org/data-fields/list',
            fake_response(403, {'errorCode': 'forbidden', 'errorMessage': f'key {API_KEY} lacks data-field.read'}),
        )
        client = ChiliPiperClient(API_KEY)
        with patch_http(fake):
            with self.assertRaises(ChiliPiperAuthError) as auth:
                client.health_ping()
            with self.assertRaises(ChiliPiperPermissionError) as perm:
                client.list_data_fields()
        self.assertNotIn(API_KEY, str(auth.exception))
        self.assertNotIn(API_KEY, str(perm.exception))
        self.assertIn('data-field.read', str(perm.exception))
        self.assertNotIn(API_KEY, repr(client))

    def test_4xx_is_not_retried(self, sleep):
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/nope/rest',
            fake_response(404, {'errorCode': 'not_found', 'errorMessage': 'router not found'}),
        )
        with patch_http(fake), self.assertRaises(ChiliPiperError) as ctx:
            ChiliPiperClient(API_KEY).route_lead('nope', {'PersonEmail': 'a@b.co'})
        self.assertEqual(ctx.exception.status_code, 404)
        sleep.assert_not_called()


class ChiliPiperHelperTests(SimpleTestCase):
    def test_parse_duration_formats(self):
        self.assertEqual(service.parse_duration('30 minutes'), timedelta(minutes=30))
        self.assertEqual(service.parse_duration('1 hour'), timedelta(hours=1))
        self.assertEqual(service.parse_duration('PT45M'), timedelta(minutes=45))
        self.assertEqual(service.parse_duration('PT1H30M'), timedelta(minutes=90))
        self.assertEqual(service.parse_duration('weird'), timedelta(minutes=30))

    def test_trim_routing_response_bounds_size_and_scrubs_key(self):
        response = {
            'routeId': ROUTE_ID,
            'routingLink': f'https://cp.example/r?k={API_KEY}',
            'assignments': [{'type': 'user', 'userId': 'u' * 50}] * 400,
            'schedulingAllowed': True,
            'schedulingData': {
                'duration': '30 minutes',
                'startTimes': [{'startTime': SLOT_1, 'attendees': [{}]}] * 1000,
                'failures': {},
            },
            'somethingHuge': 'x' * 100000,
        }
        trimmed = service.trim_routing_response(response, secret=API_KEY)
        dumped = json.dumps(trimmed)
        self.assertLessEqual(len(dumped), service.MAX_RAW_RESPONSE_BYTES)
        self.assertNotIn(API_KEY, dumped)
        self.assertNotIn('somethingHuge', trimmed)
        self.assertEqual(trimmed['routeId'], ROUTE_ID)
        self.assertTrue(trimmed['truncated'])


@patch('apps.integrations.services.chili_piper_client.time.sleep')
class ChiliPiperAPITests(TestCase):
    def setUp(self):
        get_registry.cache_clear()
        self.admin = User.objects.create_user(email='cp-admin@test.com', password='secret123')
        self.rep = User.objects.create_user(email='cp-rep@test.com', password='secret123')
        self.outsider = User.objects.create_user(email='cp-out@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='CP WS')
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.admin, is_active=True, role='admin')
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.rep, is_active=True, role='sales_rep')
        self.base = f'/api/v1/{self.workspace.id}/integrations'
        person = Person.objects.create(full_name='Ada Lovelace', primary_email='ada@example.com')
        self.lead = Lead.objects.create(
            workspace=self.workspace, person=person, source='manual',
            first_name='Ada', last_name='Lovelace', email='ada@example.com',
            phone='+15550001111', company='Analytical Engines', job_title='Countess',
        )

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    def connect(self, fake=None):
        fake = fake or healthy_api()
        with patch_http(fake):
            response = self.client_for(self.admin).post(
                f'{self.base}/chili-piper/connect/', {'api_key': API_KEY}, format='json'
            )
        return response, fake

    def connection(self):
        return Connection.objects.get(workspace=self.workspace, provider_key='chili-piper')

    # -- connect ---------------------------------------------------------------

    def test_connect_success_stores_encrypted_key_and_returns_routers(self, _sleep):
        response, _ = self.connect()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['status'], 'connected')
        self.assertEqual(response.data['key_last4'], '1234')
        self.assertEqual([r['slug'] for r in response.data['routers']], ['inbound-demo', 'strict', 'website-form'])
        self.assertEqual(response.data['warnings'], [])
        self.assertNotIn(API_KEY, json.dumps(response.data))

        conn = self.connection()
        self.assertEqual(conn.auth_type, AuthType.API_KEY)
        self.assertEqual(conn.credentials, {'api_key': API_KEY})
        self.assertEqual(conn.created_by, self.admin)
        self.assertEqual(len(conn.config['data_fields']), len(DATA_FIELDS))
        self.assertNotIn(API_KEY, json.dumps(conn.config))
        with db_connection.cursor() as cursor:
            cursor.execute('SELECT credentials_encrypted FROM integration_connections WHERE id = %s', [conn.id])
            raw = cursor.fetchone()[0]
        self.assertNotIn(API_KEY, raw)

    def test_connect_invalid_key_saves_nothing(self, _sleep):
        fake = FakeChiliPiper().on(
            'GET', '/v1/org/health/ping', fake_response(401, {'errorCode': 'unauthorized', 'errorMessage': 'no'})
        )
        response, _ = self.connect(fake)
        self.assertEqual(response.status_code, 400)
        self.assertIn('rejected', response.data['error'])
        self.assertFalse(Connection.objects.filter(provider_key='chili-piper').exists())

    def test_connect_requires_api_key(self, _sleep):
        response = self.client_for(self.admin).post(f'{self.base}/chili-piper/connect/', {}, format='json')
        self.assertEqual(response.status_code, 400)

    def test_connect_survives_missing_catalog_permissions(self, _sleep):
        fake = (
            FakeChiliPiper()
            .on('GET', '/v1/org/health/ping', fake_response(200, text='ok'))
            .on('POST', '/v1/org/concierge/routers/concierge/list',
                fake_response(403, {'errorCode': 'forbidden', 'errorMessage': 'needs concierge.read'}))
            .on('GET', '/v1/org/data-fields/list', fake_response(200, DATA_FIELDS))
        )
        response, _ = self.connect(fake)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['status'], 'connected')
        self.assertEqual(response.data['routers'], [])
        self.assertEqual(len(response.data['warnings']), 1)
        self.assertIn('concierge.read', response.data['warnings'][0])
        self.assertIn('routers', self.connection().config['catalog_errors'])

        status = self.client_for(self.rep).get(f'{self.base}/chili-piper/')
        self.assertTrue(status.data['connected'])
        self.assertIn('concierge.read', status.data['catalog_errors']['routers'])

    def test_connect_key_without_ping_permission_is_rejected(self, _sleep):
        fake = FakeChiliPiper().on(
            'GET', '/v1/org/health/ping',
            fake_response(403, {'errorCode': 'forbidden', 'errorMessage': 'needs api.ping'}),
        )
        response, _ = self.connect(fake)
        self.assertEqual(response.status_code, 400)
        self.assertIn('api.ping', response.data['error'])
        self.assertFalse(Connection.objects.filter(provider_key='chili-piper').exists())

    def test_non_admin_cannot_connect(self, _sleep):
        fake = healthy_api()
        with patch_http(fake):
            response = self.client_for(self.rep).post(
                f'{self.base}/chili-piper/connect/', {'api_key': API_KEY}, format='json'
            )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(fake.calls, [])

    # -- status / routers ---------------------------------------------------

    def test_status_never_returns_key(self, _sleep):
        self.connect()
        response = self.client_for(self.rep).get(f'{self.base}/chili-piper/')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['connected'])
        self.assertEqual(response.data['key_last4'], '1234')
        self.assertIsNotNone(response.data['connected_at'])
        self.assertNotIn(API_KEY, json.dumps(response.data))

        listing = self.client_for(self.admin).get(f'{self.base}/connections/')
        self.assertNotIn(API_KEY, json.dumps(listing.data))

    def test_status_when_never_connected(self, _sleep):
        response = self.client_for(self.rep).get(f'{self.base}/chili-piper/')
        self.assertEqual(response.data, {'connected': False, 'status': 'disconnected'})

    def test_outsider_gets_403(self, _sleep):
        client = self.client_for(self.outsider)
        self.assertEqual(client.get(f'{self.base}/chili-piper/').status_code, 403)
        self.assertEqual(client.get(f'{self.base}/chili-piper/routers/').status_code, 403)
        self.assertEqual(
            client.post(f'{self.base}/chili-piper/book/', {'lead_id': str(self.lead.id), 'router_slug': 'inbound-demo'}, format='json').status_code,
            403,
        )

    def test_routers_from_cache_and_refresh(self, _sleep):
        self.connect()
        fake = healthy_api()
        with patch_http(fake):
            cached = self.client_for(self.rep).get(f'{self.base}/chili-piper/routers/')
            self.assertEqual(fake.calls, [])
            refreshed = self.client_for(self.rep).get(f'{self.base}/chili-piper/routers/?refresh=1')
        self.assertEqual(len(cached.data['routers']), 3)
        self.assertEqual(len(refreshed.data['routers']), 3)
        self.assertEqual(len(fake.calls_to('/v1/org/concierge/routers/concierge/list')), 1)
        self.assertEqual(len(fake.calls_to('/v1/org/data-fields/list')), 1)

    # -- book ------------------------------------------------------------------

    def book(self, user, fake, **body):
        payload = {'lead_id': str(self.lead.id), 'router_slug': 'inbound-demo', **body}
        with patch_http(fake):
            return self.client_for(user).post(f'{self.base}/chili-piper/book/', payload, format='json')

    def test_book_without_interval_returns_link_and_sends_only_confirmed_fields(self, _sleep):
        self.connect()
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/inbound-demo/rest',
            fake_response(200, {
                'routeId': ROUTE_ID, 'routingLink': 'https://cp.example/book/abc',
                'url': 'https://cp.example/book/abc', 'schedulingAllowed': True,
                'assignments': [{'type': 'user', 'userId': 'cp-user-1'}],
            }),
        )
        response = self.book(self.rep, fake)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['routing_link'], 'https://cp.example/book/abc')
        self.assertEqual(response.data['status'], 'link_created')

        sent = fake.calls[0]['json']
        # The router has its own form fields, so only those are targets.
        self.assertEqual(sent['form'], {'PersonEmail': 'ada@example.com', 'PersonFirstName': 'Ada'})
        self.assertEqual(sent['options'], {'id': 'ada@example.com'})
        self.assertNotIn('interval', sent)

        routing = ChiliPiperRouting.objects.get(route_id=ROUTE_ID)
        self.assertEqual(routing.lead, self.lead)
        self.assertEqual(routing.created_by, self.rep)
        self.assertEqual(routing.raw_response['routeId'], ROUTE_ID)
        self.assertNotIn(API_KEY, json.dumps(routing.raw_response))
        self.assertNotIn(API_KEY, json.dumps(response.data))

    def test_book_router_without_form_fields_uses_confirmed_data_fields(self, _sleep):
        self.connect()
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/website-form/rest',
            fake_response(200, {'routeId': ROUTE_ID, 'routingLink': 'https://x', 'url': 'https://x', 'schedulingAllowed': False}),
        )
        response = self.book(self.rep, fake, router_slug='website-form')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(
            fake.calls[0]['json']['form'],
            {
                'PersonEmail': 'ada@example.com',
                'PersonFirstName': 'Ada',
                'PersonLastName': 'Lovelace',
                'Phone': '+15550001111',
                'CompanyName': 'Analytical Engines',
            },
        )  # job_title is set but PersonJobTitle is not a field of this tenant → not sent

    def test_book_form_overrides_are_merged(self, _sleep):
        self.connect()
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/strict/rest',
            fake_response(200, {'routeId': ROUTE_ID, 'routingLink': 'https://x', 'url': 'https://x', 'schedulingAllowed': False}),
        )
        response = self.book(self.rep, fake, router_slug='strict', form_overrides={'f0e1-custom-uuid': '50k'})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(fake.calls[0]['json']['form']['f0e1-custom-uuid'], '50k')

    def test_book_rejects_missing_required_router_fields(self, _sleep):
        self.connect()
        fake = FakeChiliPiper()
        response = self.book(self.rep, fake, router_slug='strict')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['missing_fields'], [{'reference': 'f0e1-custom-uuid', 'label': 'Budget'}])
        self.assertEqual(fake.calls, [])

    def test_book_unknown_router_refreshes_then_rejects(self, _sleep):
        self.connect()
        fake = healthy_api()
        response = self.book(self.rep, fake, router_slug='does-not-exist')
        self.assertEqual(response.status_code, 400)
        self.assertIn('Unknown', response.data['error'])
        self.assertEqual(len(fake.calls_to('/rest')), 0)

    def test_book_lead_from_other_workspace_is_404(self, _sleep):
        self.connect()
        other_ws = Workspace.objects.create(name='Other')
        other_lead = Lead.objects.create(
            workspace=other_ws, person=self.lead.person, source='manual', first_name='X', email='x@example.com'
        )
        fake = FakeChiliPiper()
        with patch_http(fake):
            response = self.client_for(self.rep).post(
                f'{self.base}/chili-piper/book/',
                {'lead_id': str(other_lead.id), 'router_slug': 'inbound-demo'},
                format='json',
            )
        self.assertEqual(response.status_code, 404)

    def test_book_when_not_connected(self, _sleep):
        response = self.book(self.rep, FakeChiliPiper())
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['code'], 'not_connected')

    def test_401_on_later_call_marks_connection_invalid(self, _sleep):
        self.connect()
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/inbound-demo/rest',
            fake_response(401, {'errorCode': 'unauthorized', 'errorMessage': 'revoked'}),
        )
        response = self.book(self.rep, fake)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['code'], 'invalid_api_key')
        conn = self.connection()
        self.assertEqual(conn.status, ConnectionStatus.ERROR)
        self.assertIn('401', conn.last_error)

        status = self.client_for(self.rep).get(f'{self.base}/chili-piper/')
        self.assertFalse(status.data['connected'])
        self.assertEqual(status.data['status'], 'error')

        again = self.book(self.rep, FakeChiliPiper())
        self.assertEqual(again.data['code'], 'not_connected')

    def test_403_on_book_keeps_connection(self, _sleep):
        self.connect()
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/inbound-demo/rest',
            fake_response(403, {'errorCode': 'forbidden', 'errorMessage': 'needs concierge.schedule'}),
        )
        response = self.book(self.rep, fake)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data['code'], 'missing_permission')
        self.assertIn('concierge.schedule', response.data['error'])
        self.assertEqual(self.connection().status, ConnectionStatus.CONNECTED)

    def test_route_lead_not_retried_on_5xx(self, sleep):
        self.connect()
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/inbound-demo/rest',
            fake_response(503, {'errorCode': 'down', 'errorMessage': 'down'}),
        )
        with self.assertLogs('django.request', level='ERROR'):  # 502 is logged; see read-timeout test
            response = self.book(self.rep, fake)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(len(fake.calls), 1)
        self.assertFalse(ChiliPiperRouting.objects.exists())

    def test_api_key_never_logged(self, _sleep):
        """Every log record across connect, book, 401, 5xx and retries is free of the key."""
        import logging

        records: list[str] = []

        class Capture(logging.Handler):
            def emit(self, record):
                records.append(self.format(record))

        handler = Capture(level=logging.DEBUG)
        root = logging.getLogger()
        old_level = root.level
        root.addHandler(handler)
        root.setLevel(logging.DEBUG)
        try:
            self.connect()
            flaky = FakeChiliPiper().on(
                'POST', '/v1/org/concierge/routers/inbound-demo/rest',
                fake_response(429, {'errorCode': 'rate', 'errorMessage': f'slow down {API_KEY}'}),
                fake_response(401, {'errorCode': 'unauthorized', 'errorMessage': f'bad {API_KEY}'}),
            )
            self.book(self.rep, flaky)
            verify_chili_piper_connections()
        finally:
            root.removeHandler(handler)
            root.setLevel(old_level)
        self.assertTrue(records)  # the retry warning at least was captured
        for line in records:
            self.assertNotIn(API_KEY, line)

    def _book_with_interval(self):
        self.connect()
        fake = FakeChiliPiper().on(
            'POST', '/v1/org/concierge/routers/inbound-demo/rest',
            fake_response(200, {
                'routeId': ROUTE_ID, 'routingLink': 'https://cp.example/book/abc',
                'url': 'https://cp.example/book/abc', 'schedulingAllowed': True,
                'schedulingData': {
                    'meetingTypeRef': {'id': 'mt-1', 'timestamp': '2026-01-01T00:00:00Z'},
                    'duration': '45 minutes',
                    'locations': {'default': {'type': 'CalendarPlatformConference'}},
                    'startTimes': [
                        {'startTime': SLOT_1, 'attendees': [{'type': 'ManuallyAssigned'}]},
                        {'startTime': SLOT_2, 'attendees': [{'type': 'ManuallyAssigned'}]},
                    ],
                    'failures': {},
                },
            }),
        )
        response = self.book(
            self.rep, fake,
            interval={'starts_at': '2026-10-20T00:00:00Z', 'duration': '7 days'},
            timezone='Asia/Kolkata',
        )
        return response, fake

    def test_book_with_interval_offers_slots_then_confirm_books(self, _sleep):
        response, fake = self._book_with_interval()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['status'], 'slots_offered')
        self.assertEqual(response.data['start_times'], [SLOT_1, SLOT_2])
        sent = fake.calls[0]['json']
        self.assertEqual(sent['interval'], {'startsAt': '2026-10-20T00:00:00Z', 'duration': '7 days'})
        self.assertEqual(sent['options']['timezone'], 'Asia/Kolkata')

        confirm_fake = FakeChiliPiper().on(
            'POST', f'/v1/org/concierge/routing/{ROUTE_ID}/schedule-simple',
            fake_response(200, {'meetingId': MEETING_ID}),
        )
        with patch_http(confirm_fake):
            confirmed = self.client_for(self.rep).post(
                f'{self.base}/chili-piper/book/confirm/',
                {'route_id': ROUTE_ID, 'start_time': '2026-10-20T10:30:00+00:00'},
                format='json',
            )
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertEqual(confirmed.data['meeting_id'], MEETING_ID)
        self.assertEqual(confirm_fake.calls[0]['json'], {'startTime': SLOT_2})

        booking = DemoBooking.objects.get(id=confirmed.data['demo_booking_id'])
        self.assertEqual(booking.source, 'chili_piper')
        self.assertEqual(booking.lead, self.lead)
        self.assertEqual(booking.start_time, parse_datetime(SLOT_2))
        self.assertEqual(booking.end_time - booking.start_time, timedelta(minutes=45))

        routing = ChiliPiperRouting.objects.get(meeting_id=MEETING_ID)
        self.assertEqual(routing.status, ChiliPiperRouting.Status.SCHEDULED)

        with patch_http(FakeChiliPiper()):
            twice = self.client_for(self.rep).post(
                f'{self.base}/chili-piper/book/confirm/',
                {'route_id': ROUTE_ID, 'start_time': SLOT_2},
                format='json',
            )
        self.assertEqual(twice.status_code, 409)
        self.assertEqual(DemoBooking.objects.filter(source='chili_piper').count(), 1)

    def test_confirm_rejects_slot_not_offered(self, _sleep):
        self._book_with_interval()
        fake = FakeChiliPiper()
        with patch_http(fake):
            response = self.client_for(self.rep).post(
                f'{self.base}/chili-piper/book/confirm/',
                {'route_id': ROUTE_ID, 'start_time': '2026-10-21T09:00:00Z'},
                format='json',
            )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(fake.calls, [])

    def test_confirm_failure_releases_claim(self, _sleep):
        self._book_with_interval()
        fake = FakeChiliPiper().on(
            'POST', f'/v1/org/concierge/routing/{ROUTE_ID}/schedule-simple',
            fake_response(400, {'errorCode': 'slot_taken', 'errorMessage': 'slot no longer available'}),
        )
        with patch_http(fake):
            response = self.client_for(self.rep).post(
                f'{self.base}/chili-piper/book/confirm/',
                {'route_id': ROUTE_ID, 'start_time': SLOT_1},
                format='json',
            )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            ChiliPiperRouting.objects.get(route_id=ROUTE_ID).status,
            ChiliPiperRouting.Status.SLOTS_OFFERED,
        )

    def test_confirm_read_timeout_keeps_claim(self, _sleep):
        self._book_with_interval()
        fake = FakeChiliPiper().on(
            'POST', f'/v1/org/concierge/routing/{ROUTE_ID}/schedule-simple',
            requests.ReadTimeout('slow'),
        )
        # assertLogs swaps out django.request's handlers: the 5xx log's admin-email
        # handler crashes rendering its template under Python 3.14 + Django 4.2.
        with patch_http(fake), self.assertLogs('django.request', level='ERROR'):
            response = self.client_for(self.rep).post(
                f'{self.base}/chili-piper/book/confirm/',
                {'route_id': ROUTE_ID, 'start_time': SLOT_1},
                format='json',
            )
        self.assertEqual(response.status_code, 502)
        self.assertEqual(
            ChiliPiperRouting.objects.get(route_id=ROUTE_ID).status,
            ChiliPiperRouting.Status.SCHEDULING,
        )

    # -- Schedule demo sheet: confirm saves its fields ------------------------------

    def _confirm(self, extra, fake=None):
        fake = fake or FakeChiliPiper().on(
            'POST', f'/v1/org/concierge/routing/{ROUTE_ID}/schedule-simple',
            fake_response(200, {'meetingId': MEETING_ID}),
        )
        with patch_http(fake):
            response = self.client_for(self.rep).post(
                f'{self.base}/chili-piper/book/confirm/',
                {'route_id': ROUTE_ID, 'start_time': SLOT_1, **extra},
                format='json',
            )
        return response, fake

    def test_confirm_saves_schedule_demo_fields_on_the_booking(self, _sleep):
        self._book_with_interval()
        event = Event.objects.create(workspace=self.workspace, owner=self.admin, name='Summit')
        response, _ = self._confirm({
            'event_name': 'Product overview',
            'notes': 'Wants the API tour',
            'workspace_event_id': str(event.id),
        })
        self.assertEqual(response.status_code, 200, response.data)
        booking = DemoBooking.objects.get(id=response.data['demo_booking_id'])
        self.assertEqual(booking.event_name, 'Product overview')
        self.assertEqual(booking.workspace_event, event)
        self.assertEqual(booking.mode, 'chili_piper')
        self.assertEqual(booking.notes, 'Wants the API tour\n\nBooked through Chili Piper (Inbound demo router).')

    def test_confirm_updates_the_lead_like_any_demo(self, _sleep):
        from apps.leads.models.activity import LeadActivity

        self._book_with_interval()
        response, _ = self._confirm({'event_name': 'Product overview'})
        self.assertEqual(response.status_code, 200, response.data)
        booking_id = response.data['demo_booking_id']
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.demo_booking_id, booking_id)
        self.assertTrue(
            LeadActivity.objects.filter(lead=self.lead, action='demo_booking_created').exists()
        )

    def test_confirm_books_even_when_another_demo_overlaps(self, _sleep):
        # Chili Piper has already booked the meeting — an overlapping Pana demo must
        # not leave it without a DemoBooking.
        DemoBooking.objects.create(
            workspace=self.workspace, lead_name='Other', lead_email='o@example.com',
            start_time=parse_datetime(SLOT_1), end_time=parse_datetime(SLOT_1) + timedelta(minutes=45),
            status='scheduled', source='manual', mode='google_meet',
        )
        self._book_with_interval()
        response, _ = self._confirm({})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(DemoBooking.objects.filter(id=response.data['demo_booking_id']).exists())

    def test_confirm_without_event_falls_back_to_the_leads_event(self, _sleep):
        event = Event.objects.create(workspace=self.workspace, owner=self.admin, name='Lead event')
        Lead.objects.filter(id=self.lead.id).update(event=event)
        self._book_with_interval()
        response, _ = self._confirm({})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(DemoBooking.objects.get(id=response.data['demo_booking_id']).workspace_event, event)

    def test_confirm_rejects_event_from_another_workspace_before_booking(self, _sleep):
        self._book_with_interval()
        other = Workspace.objects.create(name='Other WS')
        foreign = Event.objects.create(workspace=other, owner=self.admin, name='Not ours')
        response, fake = self._confirm({'workspace_event_id': str(foreign.id)})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'event_not_found')
        self.assertEqual(fake.calls, [])  # nothing was booked in Chili Piper
        self.assertEqual(
            ChiliPiperRouting.objects.get(route_id=ROUTE_ID).status,
            ChiliPiperRouting.Status.SLOTS_OFFERED,
        )

    # -- router people (Schedule demo: router → rep → that rep's slots) ----------------

    ROUTER_DETAIL = {
        'id': 'r-1', 'workspaceId': 'cp-ws-1', 'slug': 'inbound-demo',
        'routing': {
            'known': True, 'representable': True,
            'rows': [
                {'ruleId': 'rule-in', 'outcome': {'type': 'Schedule', 'distributionId': 'd-india'}},
                {'ruleId': 'rule-us', 'outcome': {
                    'type': 'Schedule', 'userId': 'u-divya',
                    'additionalAssignments': [{'type': 'UseAssignmentTable', 'ruleId': 't', 'columnKey': 'c'}],
                }},
                {'outcome': {'type': 'Redirect', 'url': 'https://example.com'}},
            ],
            'catchAll': {'outcome': {'type': 'Schedule', 'userId': 'u-ravi'}},
        },
    }
    DISTRIBUTIONS = {
        'results': [
            {'id': 'd-other', 'published': {'distributionId': 'd-other', 'name': 'Other', 'weights': {'u-x': 1}}},
            {'id': 'd-india', 'published': {
                'distributionId': 'd-india', 'name': 'India RR',
                # weight 0 = paused in the round robin → not offered
                'weights': {'u-ravi': 1, 'u-priya': 2, 'u-paused': 0},
            }},
        ],
        'total': 2, 'page': 0, 'pageSize': 50,
    }

    @staticmethod
    def _user(user_id, name, slug=None):
        body = {'id': user_id, 'name': name, 'email': f'{user_id}@example.com'}
        if slug:
            body['slug'] = slug
        return ('GET', f'/v1/org/user/read/{user_id}', fake_response(200, body))

    def _people(self, fake):
        with patch_http(fake):
            return self.client_for(self.rep).get(f'{self.base}/chili-piper/routers/inbound-demo/people/')

    def test_router_people_lists_direct_and_round_robin_reps(self, _sleep):
        self.connect()
        fake = (
            FakeChiliPiper()
            .on('GET', '/v1/org/concierge/routers/concierge/r-1', fake_response(200, self.ROUTER_DETAIL))
            .on('PUT', '/v2/org/distribution/list', fake_response(200, self.DISTRIBUTIONS))
            .on(*self._user('u-ravi', 'Ravi Kumar', slug='ravi'))
            .on(*self._user('u-priya', 'Priya S', slug='priya'))
            .on(*self._user('u-divya', 'Divya R'))  # no slug → cannot be forced
        )
        response = self._people(fake)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data['people'],
            [
                {'user_id': 'u-divya', 'name': 'Divya R', 'bookable': False},
                {'user_id': 'u-priya', 'name': 'Priya S', 'bookable': True},
                {'user_id': 'u-ravi', 'name': 'Ravi Kumar', 'bookable': True},
            ],
        )
        self.assertEqual(fake.calls_to('/v1/org/user/read/u-paused'), [])
        self.assertEqual(len(fake.calls_to('/v1/org/user/read/u-ravi')), 1)  # in two paths, read once
        self.assertEqual(fake.calls_to('/v2/org/distribution/list')[0]['json'], {'page': 0, 'pageSize': 50})
        self.assertEqual(len(response.data['notes']), 1)
        self.assertIn('assignment table', response.data['notes'][0])

        # Names are cached: a second open reads no users.
        again = (
            FakeChiliPiper()
            .on('GET', '/v1/org/concierge/routers/concierge/r-1', fake_response(200, self.ROUTER_DETAIL))
            .on('PUT', '/v2/org/distribution/list', fake_response(200, self.DISTRIBUTIONS))
        )
        self.assertEqual(self._people(again).status_code, 200)

    def test_router_people_without_distribution_read_still_lists_direct_reps(self, _sleep):
        self.connect()
        fake = (
            FakeChiliPiper()
            .on('GET', '/v1/org/concierge/routers/concierge/r-1', fake_response(200, self.ROUTER_DETAIL))
            .on('PUT', '/v2/org/distribution/list',
                fake_response(403, {'errorCode': 'forbidden', 'errorMessage': 'Missing distribution.read'}))
            .on(*self._user('u-ravi', 'Ravi Kumar', slug='ravi'))
            .on(*self._user('u-divya', 'Divya R', slug='divya'))
        )
        response = self._people(fake)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([p['name'] for p in response.data['people']], ['Divya R', 'Ravi Kumar'])
        self.assertTrue(any('round-robin' in note for note in response.data['notes']))
        self.assertEqual(self.connection().status, ConnectionStatus.CONNECTED)

    def test_router_people_unknown_router_is_400(self, _sleep):
        self.connect()
        with patch_http(FakeChiliPiper()):
            response = self.client_for(self.rep).get(f'{self.base}/chili-piper/routers/nope/people/')
        self.assertEqual(response.status_code, 400)

    def test_book_with_picked_rep_forces_assignee(self, _sleep):
        self.connect()
        fake = FakeChiliPiper().on(*self._user('u-priya', 'Priya S', slug='priya')).on(
            'POST', '/v1/org/concierge/routers/inbound-demo/rest',
            fake_response(200, {
                'routeId': ROUTE_ID, 'routingLink': 'https://cp.example/book/abc', 'schedulingAllowed': True,
                'schedulingData': {'duration': '30 minutes', 'startTimes': [{'startTime': SLOT_1, 'attendees': []}]},
            }),
        )
        response = self.book(
            self.rep, fake,
            interval={'starts_at': '2026-10-20T00:00:00Z', 'duration': '14 days'},
            assignee_user_id='u-priya',
        )
        self.assertEqual(response.status_code, 201, response.data)
        sent = fake.calls_to('/v1/org/concierge/routers/inbound-demo/rest')[0]['json']
        self.assertEqual(sent['options']['assignee'], 'priya')
        self.assertEqual(response.data['assigned_user_slug'], 'priya')
        self.assertEqual(response.data['start_times'], [SLOT_1])

        _, _ = self._confirm({})
        booking = DemoBooking.objects.get(source='chili_piper')
        self.assertEqual(booking.notes, 'Booked through Chili Piper with Priya S (Inbound demo router).')

    def test_book_with_rep_without_slug_is_rejected_before_routing(self, _sleep):
        self.connect()
        fake = FakeChiliPiper().on(*self._user('u-divya', 'Divya R'))
        response = self.book(
            self.rep, fake,
            interval={'starts_at': '2026-10-20T00:00:00Z', 'duration': '14 days'},
            assignee_user_id='u-divya',
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('pick another rep', response.data['error'])
        self.assertEqual(fake.calls_to('/v1/org/concierge/routers/inbound-demo/rest'), [])

    # -- disconnect --------------------------------------------------------------

    def test_disconnect_wipes_key(self, _sleep):
        response, _ = self.connect()
        conn_id = response.data['connection_id']
        with patch_http(FakeChiliPiper()):
            denied = self.client_for(self.rep).delete(f'/api/v1/integrations/connections/{conn_id}/')
            self.assertEqual(denied.status_code, 403)
            ok = self.client_for(self.admin).delete(f'/api/v1/integrations/connections/{conn_id}/')
        self.assertEqual(ok.status_code, 200)
        conn = self.connection()
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)
        self.assertEqual(conn.credentials, {})
        self.assertNotIn('routers', conn.config)

        status = self.client_for(self.rep).get(f'{self.base}/chili-piper/')
        self.assertFalse(status.data['connected'])
        self.assertEqual(status.data['key_last4'], '')

    # -- daily verify task ---------------------------------------------------------

    def test_verify_task(self, _sleep):
        self.connect()
        other_ws = Workspace.objects.create(name='Other CP')
        bad = Connection.objects.create(
            workspace=other_ws, provider_key='chili-piper', auth_type=AuthType.API_KEY,
            credentials={'api_key': 'revoked-key'}, config={'key_last4': '-key'},
            status=ConnectionStatus.CONNECTED,
        )

        def ping(method, url, headers=None, json=None, timeout=None, params=None):
            if headers['Authorization'] == 'Bearer revoked-key':
                return fake_response(401, {'errorCode': 'unauthorized', 'errorMessage': 'revoked'})
            return fake_response(200, text='ok')

        with patch.object(requests.Session, 'request', side_effect=ping):
            result = verify_chili_piper_connections()
        self.assertEqual(result, {'valid': 1, 'invalid': 1, 'failed': 0})
        bad.refresh_from_db()
        self.assertEqual(bad.status, ConnectionStatus.ERROR)
        self.assertEqual(self.connection().status, ConnectionStatus.CONNECTED)
        self.assertIsNotNone(self.connection().config['last_verified_at'])

    def test_verify_task_outage_leaves_connected(self, _sleep):
        self.connect()
        fake = FakeChiliPiper().on('GET', '/v1/org/health/ping', fake_response(503, {'errorCode': 'x', 'errorMessage': 'down'}))
        with patch_http(fake):
            result = verify_chili_piper_connections()
        self.assertEqual(result, {'valid': 0, 'invalid': 0, 'failed': 1})
        self.assertEqual(self.connection().status, ConnectionStatus.CONNECTED)

    def test_verify_task_network_error_leaves_connected(self, _sleep):
        self.connect()
        before = self.connection().config['last_verified_at']
        fake = FakeChiliPiper().on('GET', '/v1/org/health/ping', requests.ConnectionError('dns failure'))
        with patch_http(fake):
            result = verify_chili_piper_connections()
        self.assertEqual(result, {'valid': 0, 'invalid': 0, 'failed': 1})
        conn = self.connection()
        self.assertEqual(conn.status, ConnectionStatus.CONNECTED)
        self.assertEqual(conn.last_error, '')
        self.assertEqual(conn.config['last_verified_at'], before)
