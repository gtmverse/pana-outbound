"""Chili Piper configuration page: settings, mappings, lead-owner assignment, test run."""

import json
import logging
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.custom_fields.models import CustomField
from apps.integrations.models import ChiliPiperRouting, Connection
from apps.integrations.providers.chili_piper.tests.test_chili_piper import (
    API_KEY,
    DATA_FIELDS,
    ROUTE_ID,
    FakeChiliPiper,
    fake_response,
    patch_http,
)
from apps.integrations.providers.registry import get_registry
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

ROUTERS = {
    'routers': [
        {
            'router': {'id': 'r-1', 'name': 'Demo requests', 'slug': 'demo', 'acceptsRouting': True},
            'formFields': [
                {'reference': 'PersonEmail', 'label': 'Email', 'requirement': {'type': 'Required'},
                 'fieldType': {'type': 'Email'}, 'order': 0},
                {'reference': 'PersonFirstName', 'label': 'First name', 'requirement': {'type': 'Optional'},
                 'fieldType': {'type': 'ShortText'}, 'order': 1},
                {'reference': 'region-uuid', 'label': 'Region', 'requirement': {'type': 'Required'},
                 'fieldType': {'type': 'Picklist', 'values': ['EMEA', 'APAC']}, 'order': 2},
                {'reference': 'notes-uuid', 'label': 'Notes', 'requirement': {'type': 'Optional'},
                 'fieldType': {'type': 'LongText'}, 'order': 3},
            ],
            'workspaceId': 'cp-ws-1',
        },
        {
            'router': {'id': 'r-2', 'name': 'Partners', 'slug': 'partners', 'acceptsRouting': True},
            'formFields': [
                {'reference': 'PersonEmail', 'label': 'Email', 'requirement': {'type': 'Required'},
                 'fieldType': {'type': 'Email'}, 'order': 0},
                {'reference': 'PersonLastName', 'label': 'Last name', 'requirement': {'type': 'Required'},
                 'fieldType': {'type': 'ShortText'}, 'order': 1},
            ],
            'workspaceId': 'cp-ws-1',
        },
    ]
}

LINK_RESPONSE = {
    'routeId': ROUTE_ID, 'routingLink': 'https://cp.example/book/abc',
    'url': 'https://cp.example/book/abc', 'schedulingAllowed': True,
}


def api(**extra):
    fake = (
        FakeChiliPiper()
        .on('GET', '/v1/org/health/ping', fake_response(200, text='ok'))
        .on('POST', '/v1/org/concierge/routers/concierge/list', fake_response(200, ROUTERS))
        .on('GET', '/v1/org/data-fields/list', fake_response(200, DATA_FIELDS))
    )
    for (method, path), response in extra.items():
        fake.on(method, path, response)
    return fake


def users_response(*users):
    return fake_response(200, {'results': list(users), 'total': len(users), 'page': 0, 'pageSize': 50})


@patch('apps.integrations.services.chili_piper_client.time.sleep')
class ChiliPiperConfigTests(TestCase):
    def setUp(self):
        get_registry.cache_clear()
        self.admin = User.objects.create_user(email='cp-admin@test.com', password='secret123')
        self.rep = User.objects.create_user(email='Owner.Rep@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='CP Config WS')
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.admin, is_active=True, role='admin')
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.rep, is_active=True, role='sales_rep')
        CustomField.objects.create(
            workspace=self.workspace, category='lead', label='Budget', name='budget', type='short_text'
        )
        self.base = f'/api/v1/{self.workspace.id}/integrations/chili-piper'
        person = Person.objects.create(full_name='Ada Lovelace', primary_email='ada@example.com')
        self.lead = Lead.objects.create(
            workspace=self.workspace, person=person, source='manual',
            first_name='Ada', last_name='Lovelace', email='ada@example.com',
            company='Analytical Engines', custom_fields_data={'budget': '50k'},
            assigned_to=self.rep, captured_by=self.admin,
        )
        with patch_http(api()):
            response = self.as_user(self.admin).post(
                f'/api/v1/{self.workspace.id}/integrations/chili-piper/connect/',
                {'api_key': API_KEY}, format='json',
            )
        assert response.status_code == 200, response.data

    def as_user(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    def connection(self):
        return Connection.objects.get(workspace=self.workspace, provider_key='chili-piper')

    def put(self, body, user=None, fake=None):
        with patch_http(fake or FakeChiliPiper()):
            return self.as_user(user or self.admin).put(f'{self.base}/config/', body, format='json')

    def get_config(self, query=''):
        return self.as_user(self.rep).get(f'{self.base}/config/{query}')

    # -- defaults ------------------------------------------------------------------

    def test_defaults_when_config_empty(self, _sleep):
        response = self.get_config()
        self.assertEqual(response.status_code, 200)
        settings = response.data['settings']
        self.assertTrue(settings['using_default_mappings'])
        self.assertEqual(settings['default_router_slug'], '')
        self.assertEqual(settings['calendar_assignment'], 'chili_piper_routing')
        # No router chosen → targets are the tenant's data fields; defaults filtered to them.
        self.assertEqual(
            settings['field_mappings'],
            [
                {'source': 'email', 'target': 'PersonEmail'},
                {'source': 'first_name', 'target': 'PersonFirstName'},
                {'source': 'last_name', 'target': 'PersonLastName'},
                {'source': 'phone', 'target': 'Phone'},
                {'source': 'company', 'target': 'CompanyName'},
            ],
        )
        sources = [f['key'] for f in response.data['source_fields']]
        self.assertIn('linkedin_url', sources)
        self.assertIn('custom:budget', sources)
        self.assertEqual([r['slug'] for r in response.data['routers']], ['demo', 'partners'])

    def test_picklist_options_cached(self, _sleep):
        response = self.get_config('?router_slug=demo')
        region = next(t for t in response.data['target_fields'] if t['reference'] == 'region-uuid')
        self.assertTrue(region['select'])
        self.assertEqual(region['options'], ['EMEA', 'APAC'])
        self.assertTrue(region['required'])

    # -- permissions ------------------------------------------------------------------

    def test_member_can_read_but_not_write(self, _sleep):
        self.assertEqual(self.get_config().status_code, 200)
        self.assertEqual(self.put({'default_router_slug': 'demo'}, user=self.rep).status_code, 403)
        with patch_http(FakeChiliPiper()):
            test = self.as_user(self.rep).post(f'{self.base}/config/test/', {}, format='json')
        self.assertEqual(test.status_code, 403)

    # -- router change + validation -----------------------------------------------------

    def test_router_change_resets_mappings_and_reports_unmapped_required(self, _sleep):
        response = self.put({
            'default_router_slug': 'demo',
            'field_mappings': [{'source': 'company', 'target': 'notes-uuid'}],  # ignored: router changed
        })
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data['settings']['field_mappings'],
            [{'source': 'email', 'target': 'PersonEmail'}, {'source': 'first_name', 'target': 'PersonFirstName'}],
        )
        self.assertTrue(any('reset' in w for w in response.data['warnings']))
        self.assertEqual(response.data['unmapped_required'], [{'reference': 'region-uuid', 'label': 'Region'}])
        self.assertTrue(any('Region' in w for w in response.data['warnings']))

        # Customise, then switch router: mappings reset, static dropped.
        ok = self.put({
            'field_mappings': [{'source': 'email', 'target': 'PersonEmail'}, {'source': 'company', 'target': 'notes-uuid'}],
            'static_mappings': [{'target': 'region-uuid', 'value': 'EMEA'}],
        })
        self.assertEqual(ok.status_code, 200, ok.data)
        self.assertEqual(ok.data['unmapped_required'], [])

        switched = self.put({'default_router_slug': 'partners'})
        self.assertEqual(switched.status_code, 200, switched.data)
        self.assertEqual(
            switched.data['settings']['field_mappings'],
            [{'source': 'email', 'target': 'PersonEmail'}, {'source': 'last_name', 'target': 'PersonLastName'}],
        )
        self.assertEqual(switched.data['settings']['static_mappings'], [])
        self.assertTrue(any('static mapping' in w for w in switched.data['warnings']))

    def test_hint_lists_account_fields_the_router_does_not_collect(self, _sleep):
        self.put({'default_router_slug': 'partners'})  # router collects Email, Last name
        data = self.get_config().data
        self.assertEqual(
            data['fields_not_on_router'],
            [
                {'reference': 'PersonFirstName', 'label': 'First Name'},
                {'reference': 'Phone', 'label': 'Phone'},
                {'reference': 'CompanyName', 'label': 'Company Name'},
            ],
        )
        # No router chosen → every data field is a target, so nothing to hint.
        self.assertEqual(self.get_config('?router_slug=').data['fields_not_on_router'], [])

    def test_router_with_form_fields_only_receives_its_own_fields(self, _sleep):
        """Spec doesn't say whether extra `form` keys are accepted — keep them off the wire."""
        self.put({'default_router_slug': 'partners'})
        fake = FakeChiliPiper().on('POST', '/v1/org/concierge/routers/partners/rest', fake_response(200, LINK_RESPONSE))
        with patch_http(fake):
            response = self.as_user(self.rep).post(
                f'{self.base}/book/', {'lead_id': str(self.lead.id), 'router_slug': 'partners'}, format='json'
            )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(
            fake.calls[0]['json']['form'],
            {'PersonEmail': 'ada@example.com', 'PersonLastName': 'Lovelace'},
        )  # company is set on the lead but CompanyName isn't on this router → not sent

    def test_get_preview_of_other_router_does_not_save(self, _sleep):
        self.put({'default_router_slug': 'demo'})
        preview = self.get_config('?router_slug=partners')
        self.assertEqual(preview.data['settings']['default_router_slug'], 'partners')
        self.assertEqual(preview.data['saved_router_slug'], 'demo')
        self.assertTrue(preview.data['settings']['using_default_mappings'])
        self.assertEqual(self.get_config().data['settings']['default_router_slug'], 'demo')

    def test_validation_errors(self, _sleep):
        self.put({'default_router_slug': 'demo'})
        cases = [
            ({'field_mappings': [{'source': 'email', 'target': 'NotAField'}]}, 'not a field'),
            ({'field_mappings': [{'source': 'nonsense', 'target': 'PersonEmail'}]}, 'unknown Pana Outbound field'),
            ({'field_mappings': [
                {'source': 'email', 'target': 'PersonEmail'},
                {'source': 'first_name', 'target': 'PersonEmail'},
            ]}, 'more than once'),
            ({'field_mappings': [{'source': 'country', 'target': 'region-uuid'}]}, 'dropdown'),
            ({'static_mappings': [{'target': 'region-uuid', 'value': 'Mars'}]}, 'not an option'),
            ({'field_mappings': [{'source': 'email', 'target': 'PersonEmail'}],
              'static_mappings': [{'target': 'PersonEmail', 'value': 'x@y.z'}]}, 'more than once'),
            ({'static_mappings': [{'target': 'notes-uuid', 'value': ''}]}, 'needs a value'),
            ({'default_router_slug': 'ghost'}, 'Unknown router'),
            ({'calendar_assignment': 'random'}, 'calendar_assignment'),
        ]
        for body, expected in cases:
            with self.subTest(body=body):
                response = self.put(body)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertTrue(any(expected in e for e in response.data['errors']), response.data['errors'])

    def test_static_value_must_match_select_option(self, _sleep):
        self.put({'default_router_slug': 'demo'})
        ok = self.put({'static_mappings': [{'target': 'region-uuid', 'value': 'APAC'}]})
        self.assertEqual(ok.status_code, 200, ok.data)
        self.assertEqual(ok.data['settings']['static_mappings'], [{'target': 'region-uuid', 'value': 'APAC'}])

    # -- booking uses the config ---------------------------------------------------------

    def test_booking_payload_static_plus_fields_plus_overrides(self, _sleep):
        self.put({'default_router_slug': 'demo'})
        self.put({
            'field_mappings': [
                {'source': 'email', 'target': 'PersonEmail'},
                {'source': 'custom:budget', 'target': 'notes-uuid'},
            ],
            'static_mappings': [{'target': 'region-uuid', 'value': 'EMEA'}],
        })
        fake = FakeChiliPiper().on('POST', '/v1/org/concierge/routers/demo/rest', fake_response(200, LINK_RESPONSE))
        with patch_http(fake):
            response = self.as_user(self.rep).post(
                f'{self.base}/book/',
                {'lead_id': str(self.lead.id), 'router_slug': 'demo', 'form_overrides': {'region-uuid': 'APAC'}},
                format='json',
            )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(
            fake.calls[0]['json']['form'],
            {'PersonEmail': 'ada@example.com', 'notes-uuid': '50k', 'region-uuid': 'APAC'},
        )  # override beat the static EMEA; first name no longer mapped → not sent

    def test_routers_endpoint_returns_default_router(self, _sleep):
        self.put({'default_router_slug': 'demo'})
        response = self.as_user(self.rep).get(f'{self.base}/routers/')
        self.assertEqual(response.data['default_router_slug'], 'demo')

    def test_reconnect_keeps_settings(self, _sleep):
        self.put({'default_router_slug': 'demo'})
        with patch_http(api()):
            self.as_user(self.admin).post(f'{self.base}/connect/', {'api_key': API_KEY}, format='json')
        self.assertEqual(self.get_config().data['settings']['default_router_slug'], 'demo')

    # -- lead owner ------------------------------------------------------------------------

    def _book(self, fake):
        with patch_http(fake):
            return self.as_user(self.rep).post(
                f'{self.base}/book/',
                {'lead_id': str(self.lead.id), 'router_slug': 'partners'},
                format='json',
            )

    def test_lead_owner_forces_assignee_and_caches_slug(self, _sleep):
        self.put({'default_router_slug': 'partners'})
        saved = self.put(
            {'calendar_assignment': 'lead_owner'},
            fake=FakeChiliPiper().on('GET', '/v1/org/user/find', users_response()),
        )
        self.assertEqual(saved.status_code, 200, saved.data)
        self.assertIsNone(saved.data['user_lookup_error'])

        fake = (
            FakeChiliPiper()
            .on('GET', '/v1/org/user/find', users_response(
                {'id': 'u-9', 'name': 'Similar', 'email': 'owner.rep@test.com.au', 'slug': 'wrong-one'},
                {'id': 'u-1', 'name': 'Owner Rep', 'email': 'owner.rep@TEST.com', 'slug': 'owner-rep'},
            ))
            .on('POST', '/v1/org/concierge/routers/partners/rest', fake_response(200, LINK_RESPONSE))
        )
        response = self._book(fake)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(fake.calls_to('/v1/org/user/find')[0]['params']['query'], 'Owner.Rep@test.com')
        self.assertEqual(fake.calls_to('/rest')[0]['json']['options']['assignee'], 'owner-rep')
        self.assertEqual(response.data['assigned_user_slug'], 'owner-rep')
        routing = ChiliPiperRouting.objects.get(route_id=ROUTE_ID)
        self.assertEqual(routing.assigned_user_slug, 'owner-rep')

        # Second booking: slug comes from the cache, no user/find call.
        ChiliPiperRouting.objects.all().delete()
        again = FakeChiliPiper().on('POST', '/v1/org/concierge/routers/partners/rest', fake_response(200, LINK_RESPONSE))
        self.assertEqual(self._book(again).status_code, 201)
        self.assertEqual(again.calls_to('/v1/org/user/find'), [])
        self.assertEqual(again.calls[0]['json']['options']['assignee'], 'owner-rep')

        # Refresh routers clears the cache.
        with patch_http(api()):
            self.as_user(self.rep).get(f'{self.base}/routers/?refresh=1')
        self.assertNotIn('user_slugs', self.connection().config)

    def test_lead_owner_falls_back_when_no_match(self, _sleep):
        self.put({'default_router_slug': 'partners'})
        self.put({'calendar_assignment': 'lead_owner'},
                 fake=FakeChiliPiper().on('GET', '/v1/org/user/find', users_response()))
        fake = (
            FakeChiliPiper()
            .on('GET', '/v1/org/user/find', users_response())
            .on('POST', '/v1/org/concierge/routers/partners/rest', fake_response(200, LINK_RESPONSE))
        )
        response = self._book(fake)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertNotIn('assignee', fake.calls_to('/rest')[0]['json']['options'])
        self.assertIn('No Chili Piper user', response.data['assignment_note'])

    def test_lead_owner_without_user_read_warns_and_still_books(self, _sleep):
        forbidden = fake_response(403, {'errorCode': 'forbidden', 'errorMessage': 'needs user.read'})
        self.put({'default_router_slug': 'partners'})
        saved = self.put({'calendar_assignment': 'lead_owner'},
                         fake=FakeChiliPiper().on('GET', '/v1/org/user/find', forbidden))
        self.assertEqual(saved.status_code, 200, saved.data)
        self.assertIn('user.read', saved.data['user_lookup_error'])
        self.assertTrue(any('user.read' in w for w in saved.data['warnings']))

        fake = (
            FakeChiliPiper()
            .on('GET', '/v1/org/user/find', forbidden)
            .on('POST', '/v1/org/concierge/routers/partners/rest', fake_response(200, LINK_RESPONSE))
        )
        response = self._book(fake)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertNotIn('assignee', fake.calls_to('/rest')[0]['json']['options'])
        self.assertIn('user.read', response.data['assignment_note'])
        self.assertIn('user.read', self.get_config().data['user_lookup_error'])

    # -- test endpoint ------------------------------------------------------------------

    def test_dry_run_only_pings(self, _sleep):
        self.put({'default_router_slug': 'demo'})
        fake = FakeChiliPiper().on('GET', '/v1/org/health/ping', fake_response(200, text='ok'))
        with patch_http(fake):
            response = self.as_user(self.admin).post(f'{self.base}/config/test/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([c['url'].rsplit('/fire-edge', 1)[1] for c in fake.calls], ['/v1/org/health/ping'])
        self.assertEqual(response.data['form'], {'PersonEmail': 'test.lead@example.com', 'PersonFirstName': 'Test'})
        self.assertEqual(response.data['missing_required'], [{'reference': 'region-uuid', 'label': 'Region'}])
        self.assertIsNone(response.data['live'])

    def test_live_test_routes_but_never_schedules_or_saves(self, _sleep):
        self.put({'default_router_slug': 'partners'})
        fake = (
            FakeChiliPiper()
            .on('GET', '/v1/org/health/ping', fake_response(200, text='ok'))
            .on('POST', '/v1/org/concierge/routers/partners/rest', fake_response(200, LINK_RESPONSE))
        )
        with patch_http(fake):
            response = self.as_user(self.admin).post(
                f'{self.base}/config/test/', {'live': True, 'email': 'me@pana.events'}, format='json'
            )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['live']['routing_link'], 'https://cp.example/book/abc')
        routed = fake.calls_to('/rest')[0]['json']
        self.assertNotIn('interval', routed)
        self.assertEqual(routed['form'], {'PersonEmail': 'me@pana.events', 'PersonLastName': 'Lead'})
        self.assertEqual(fake.calls_to('/schedule-simple'), [])
        self.assertFalse(ChiliPiperRouting.objects.exists())

    def test_live_test_requires_email_and_mapped_required_fields(self, _sleep):
        self.put({'default_router_slug': 'demo'})
        ok_ping = fake_response(200, text='ok')
        with patch_http(FakeChiliPiper().on('GET', '/v1/org/health/ping', ok_ping)):
            no_email = self.as_user(self.admin).post(f'{self.base}/config/test/', {'live': True}, format='json')
        self.assertEqual(no_email.status_code, 400)

        fake = FakeChiliPiper().on('GET', '/v1/org/health/ping', ok_ping)
        with patch_http(fake):
            missing = self.as_user(self.admin).post(
                f'{self.base}/config/test/', {'live': True, 'email': 'me@pana.events'}, format='json'
            )
        self.assertEqual(missing.status_code, 400)
        self.assertEqual(missing.data['missing_fields'], [{'reference': 'region-uuid', 'label': 'Region'}])
        self.assertEqual(fake.calls_to('/rest'), [])

    # -- secrets -------------------------------------------------------------------------

    def test_api_key_never_in_config_responses_or_logs(self, _sleep):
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
            bodies = [
                self.get_config().data,
                self.put({'default_router_slug': 'partners'}).data,
                self.put({'calendar_assignment': 'lead_owner'}, fake=FakeChiliPiper().on(
                    'GET', '/v1/org/user/find',
                    fake_response(500, {'errorCode': 'x', 'errorMessage': f'boom {API_KEY}'}),
                )).data,
            ]
            fake = (
                FakeChiliPiper()
                .on('GET', '/v1/org/health/ping', fake_response(200, text='ok'))
                .on('GET', '/v1/org/user/find', users_response())
                .on('POST', '/v1/org/concierge/routers/partners/rest', fake_response(200, LINK_RESPONSE))
            )
            with patch_http(fake):
                bodies.append(self.as_user(self.admin).post(
                    f'{self.base}/config/test/', {'live': True, 'email': 'me@pana.events'}, format='json'
                ).data)
        finally:
            root.removeHandler(handler)
            root.setLevel(old_level)
        for body in bodies:
            self.assertNotIn(API_KEY, json.dumps(body, default=str))
        for line in records:
            self.assertNotIn(API_KEY, line)
        self.assertNotIn(API_KEY, json.dumps(self.connection().config))
