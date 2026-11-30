"""Tests for Attio contact → lead sync."""

from datetime import timedelta
from unittest.mock import patch, MagicMock

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services import attio_attributes
from apps.integrations.services.attio_service import sync_contacts_to_leads
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

ATTIO_RECORD = {
    "id": {
        "workspace_id": "ws-123",
        "object_id": "people",
        "record_id": "attio-contact-123",
    },
    "created_at": "2026-07-14T07:48:29Z",
    "values": {
        "email_addresses": [
            {
                "email_address": "pat.lee@example.com"
            }
        ],
        "name": [
            {
                "first_name": "Pat",
                "last_name": "Lee",
                "full_name": "Pat Lee"
            }
        ]
    }
}


# Slugs as they exist in Attio once the connection flow has provisioned them.
PROVISIONED_SLUG_MAP = {
    key: key for key in attio_attributes.CUSTOM_ATTRIBUTE_KEYS
}
PROVISIONED_ATTRIBUTES = [{"api_slug": slug} for slug in PROVISIONED_SLUG_MAP.values()]


class AttioSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='attio-sync@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Workspace A')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='attio',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={
                'access_token': 'token',
                'refresh_token': 'refresh',
            },
            config={attio_attributes.CONFIG_SLUG_MAP_KEY: PROVISIONED_SLUG_MAP},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )

        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Summit A1',
            owner=self.user,
            start_date='2026-06-01',
            end_date='2026-06-02',
        )

        self.person = Person.objects.create(
            primary_email='pat.lee@example.com',
            full_name='Pat Lee',
        )

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.post')
    def test_sync_creates_lead(self, mock_post, mock_get_token):
        mock_get_token.return_value = ('token', None)
        
        # Mock requests.post for querying records
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.json.return_value = {"data": [ATTIO_RECORD]}
        mock_post.return_value = mock_response

        result = sync_contacts_to_leads(self.workspace.id, self.event.id, self.user)
        self.assertEqual(result['created'], 1)
        self.assertEqual(result['updated'], 0)

        # Verify Lead was created in DB
        lead = Lead.objects.get(workspace=self.workspace, email='pat.lee@example.com')
        self.assertEqual(lead.matched_crm_id, 'attio-contact-123')
        self.assertEqual(lead.first_name, 'Pat')
        self.assertEqual(lead.last_name, 'Lee')

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.get')
    @patch('apps.integrations.services.attio_service.requests.post')
    def test_sync_reads_company_relationship_and_website(self, mock_post, mock_get, mock_get_token):
        """The push writes company as a Companies link and website to `website`
        when those are the attributes present; the sync must read them back."""
        mock_get_token.return_value = ('token', None)

        record = {
            "id": {"record_id": "attio-contact-123"},
            "values": {
                **ATTIO_RECORD["values"],
                "company": [{"target_object": "companies", "target_record_id": "company-1"}],
                "website": [{"original_url": "https://acme.com"}],
            },
        }
        query_response = MagicMock()
        query_response.status_code = 200
        query_response.json.return_value = {"data": [record]}
        mock_post.return_value = query_response

        company_response = MagicMock()
        company_response.status_code = 200
        company_response.json.return_value = {
            "data": {"values": {"name": [{"value": "Acme Corp"}]}}
        }
        mock_get.return_value = company_response

        sync_contacts_to_leads(self.workspace.id, self.event.id, self.user)

        lead = Lead.objects.get(workspace=self.workspace, email='pat.lee@example.com')
        self.assertEqual(lead.company, 'Acme Corp')
        self.assertEqual(lead.website, 'https://acme.com')
        mock_get.assert_called_once()
        self.assertTrue(mock_get.call_args[0][0].endswith('/objects/companies/records/company-1'))

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.get')
    @patch('apps.integrations.services.attio_service.requests.post')
    def test_sync_uses_domain_of_an_unnamed_company(self, mock_post, mock_get, mock_get_token):
        """Attio shows the domain of a company that has no name; so do we."""
        mock_get_token.return_value = ('token', None)

        record = {
            "id": {"record_id": "attio-contact-123"},
            "values": {
                **ATTIO_RECORD["values"],
                "company": [{"target_object": "companies", "target_record_id": "company-2"}],
            },
        }
        query_response = MagicMock()
        query_response.status_code = 200
        query_response.json.return_value = {"data": [record]}
        mock_post.return_value = query_response

        company_response = MagicMock()
        company_response.status_code = 200
        company_response.json.return_value = {
            "data": {"values": {"name": [], "domains": [{"domain": "mathiverse.ai"}]}}
        }
        mock_get.return_value = company_response

        sync_contacts_to_leads(self.workspace.id, self.event.id, self.user)

        lead = Lead.objects.get(workspace=self.workspace, email='pat.lee@example.com')
        self.assertEqual(lead.company, 'mathiverse.ai')

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.get')
    @patch('apps.integrations.services.attio_service.requests.post')
    def test_sync_prefers_company_name_text(self, mock_post, mock_get, mock_get_token):
        mock_get_token.return_value = ('token', None)

        record = {
            "id": {"record_id": "attio-contact-123"},
            "values": {
                **ATTIO_RECORD["values"],
                "company_name": [{"value": "Acme Text"}],
                "company": [{"target_object": "companies", "target_record_id": "company-1"}],
                "website_url": [{"original_url": "https://acme.io"}],
                "website": [{"original_url": "https://ignored.com"}],
            },
        }
        query_response = MagicMock()
        query_response.status_code = 200
        query_response.json.return_value = {"data": [record]}
        mock_post.return_value = query_response

        sync_contacts_to_leads(self.workspace.id, self.event.id, self.user)

        lead = Lead.objects.get(workspace=self.workspace, email='pat.lee@example.com')
        self.assertEqual(lead.company, 'Acme Text')
        self.assertEqual(lead.website, 'https://acme.io')
        mock_get.assert_not_called()

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.post')
    def test_get_contact_stats(self, mock_post, mock_get_token):
        mock_get_token.return_value = ('token', None)

        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.json.return_value = {"data": [ATTIO_RECORD]}
        mock_post.return_value = mock_response

        from apps.integrations.services.attio_service import get_contact_stats
        from apps.integrations.models import Connection
        conn = Connection.objects.get(workspace=self.workspace, provider_key='attio')

        stats, err = get_contact_stats(conn)
        self.assertIsNone(err)
        self.assertEqual(stats['total_contacts'], 1)
        self.assertEqual(stats['has_email_contacts'], 1)

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.get')
    @patch('apps.integrations.services.attio_service.requests.put')
    def test_push_lead_with_company_name_attribute(self, mock_put, mock_get, mock_get_token):
        mock_get_token.return_value = ('token', None)
        
        # Mock GET /attributes to return company_name
        mock_get_resp = MagicMock()
        mock_get_resp.status_code = 200
        mock_get_resp.json.return_value = {
            "data": [
                {"api_slug": "name"},
                {"api_slug": "email_addresses"},
                {"api_slug": "company_name"},
                {"api_slug": "website_url"}
            ]
        }
        mock_get_resp.json.return_value["data"].extend(PROVISIONED_ATTRIBUTES)
        mock_get.return_value = mock_get_resp

        # Mock PUT /records response
        mock_put_resp = MagicMock()
        mock_put_resp.status_code = 200
        mock_put_resp.json.return_value = {
            "data": {
                "id": {"record_id": "attio-rec-99"}
            }
        }
        mock_put.return_value = mock_put_resp

        lead = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            email="pat.lee@example.com",
            first_name="Pat",
            last_name="Lee",
            company="Acme Corp",
            website="https://acme.com"
        )

        from apps.integrations.services.attio_service import push_lead_to_attio
        from apps.integrations.models import Connection
        conn = Connection.objects.get(workspace=self.workspace, provider_key='attio')

        ok, err = push_lead_to_attio(conn, lead)
        self.assertTrue(ok)
        self.assertIsNone(err)

        # Check mock_put payload
        called_args, called_kwargs = mock_put.call_args
        payload = called_kwargs['json']
        values = payload['data']['values']
        self.assertEqual(values['company_name'], [{"value": "Acme Corp"}])
        self.assertEqual(values['website_url'], [{"original_url": "https://acme.com"}])

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.get')
    @patch('apps.integrations.services.attio_service.requests.put')
    def test_push_lead_with_company_relationship(self, mock_put, mock_get, mock_get_token):
        mock_get_token.return_value = ('token', None)
        
        # Mock GET /attributes to return standard company relation field
        mock_get_resp = MagicMock()
        mock_get_resp.status_code = 200
        mock_get_resp.json.return_value = {
            "data": [
                {"api_slug": "name"},
                {"api_slug": "email_addresses"},
                {"api_slug": "company"}
            ]
        }
        mock_get_resp.json.return_value["data"].extend(PROVISIONED_ATTRIBUTES)
        mock_get.return_value = mock_get_resp

        mock_put_resp = MagicMock()
        mock_put_resp.status_code = 200
        mock_put_resp.json.return_value = {"data": {"id": {"record_id": "attio-rec-99"}}}
        mock_put.return_value = mock_put_resp

        # Case 1: business email
        person1 = Person.objects.create(primary_email="pat.lee@acme.com", full_name="Pat Lee")
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person1,
            email="pat.lee@acme.com",
            first_name="Pat",
            last_name="Lee",
            company="Acme Corp"
        )

        from apps.integrations.services.attio_service import push_lead_to_attio
        from apps.integrations.models import Connection
        conn = Connection.objects.get(workspace=self.workspace, provider_key='attio')

        ok, err = push_lead_to_attio(conn, lead)
        self.assertTrue(ok)
        self.assertIsNone(err)

        # Check first call: Company upsert
        comp_args, comp_kwargs = mock_put.call_args_list[0]
        comp_url = comp_args[0]
        self.assertTrue(comp_url.endswith("/objects/companies/records"))
        self.assertEqual(comp_kwargs['params'], {"matching_attribute": "domains"})
        comp_payload = comp_kwargs['json']
        self.assertEqual(comp_payload['data']['values']['domains'], ["acme.com"])
        self.assertEqual(comp_payload['data']['values']['name'], "Acme Corp")

        # Check second call: Person upsert
        pers_args, pers_kwargs = mock_put.call_args_list[1]
        pers_url = pers_args[0]
        self.assertTrue(pers_url.endswith("/objects/people/records"))
        self.assertEqual(pers_kwargs['params'], {"matching_attribute": "email_addresses"})
        pers_payload = pers_kwargs['json']
        self.assertEqual(pers_payload['data']['values']['company'], [
            {
                "target_object": "companies",
                "target_record_id": "attio-rec-99"
            }
        ])

        # Case 2: free email provider (gmail.com), but has business website
        mock_put.reset_mock()
        person2 = Person.objects.create(primary_email="pat.lee@gmail.com", full_name="Pat Lee")
        lead2 = Lead.objects.create(
            workspace=self.workspace,
            person=person2,
            email="pat.lee@gmail.com",
            first_name="Pat",
            last_name="Lee",
            company="Stark Industries",
            website="starkindustries.com"
        )
        ok, err = push_lead_to_attio(conn, lead2)
        self.assertTrue(ok)
        self.assertIsNone(err)

        # Check company upsert
        comp_args, comp_kwargs = mock_put.call_args_list[0]
        self.assertEqual(comp_kwargs['json']['data']['values']['domains'], ["starkindustries.com"])
        self.assertEqual(comp_kwargs['json']['data']['values']['name'], "Stark Industries")

        # Check person upsert
        pers_args, pers_kwargs = mock_put.call_args_list[1]
        self.assertEqual(pers_kwargs['json']['data']['values']['company'], [
            {
                "target_object": "companies",
                "target_record_id": "attio-rec-99"
            }
        ])

        # Case 3: free email and no website (cannot extract domain, company omitted)
        mock_put.reset_mock()
        lead3 = Lead.objects.create(
            workspace=self.workspace,
            person=person2,
            email="pat.lee@gmail.com",
            first_name="Pat",
            last_name="Lee",
            company="Stark Industries"
        )
        ok, err = push_lead_to_attio(conn, lead3)
        self.assertTrue(ok)
        self.assertIsNone(err)

        self.assertEqual(mock_put.call_count, 1)
        called_args, called_kwargs = mock_put.call_args
        payload = called_kwargs['json']
        values = payload['data']['values']
        self.assertNotIn('company', values)
        self.assertNotIn('company_name', values)

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.get')
    @patch('apps.integrations.services.attio_service.requests.put')
    def test_push_lead_no_company_attributes(self, mock_put, mock_get, mock_get_token):
        mock_get_token.return_value = ('token', None)
        
        # Mock GET /attributes to return name/email only
        mock_get_resp = MagicMock()
        mock_get_resp.status_code = 200
        mock_get_resp.json.return_value = {
            "data": [
                {"api_slug": "name"},
                {"api_slug": "email_addresses"}
            ]
        }
        mock_get_resp.json.return_value["data"].extend(PROVISIONED_ATTRIBUTES)
        mock_get.return_value = mock_get_resp

        mock_put_resp = MagicMock()
        mock_put_resp.status_code = 200
        mock_put_resp.json.return_value = {"data": {"id": {"record_id": "attio-rec-99"}}}
        mock_put.return_value = mock_put_resp

        person1 = Person.objects.create(primary_email="pat.lee@acme.com", full_name="Pat Lee")
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person1,
            email="pat.lee@acme.com",
            first_name="Pat",
            last_name="Lee",
            company="Acme Corp"
        )

        from apps.integrations.services.attio_service import push_lead_to_attio
        from apps.integrations.models import Connection
        conn = Connection.objects.get(workspace=self.workspace, provider_key='attio')

        ok, err = push_lead_to_attio(conn, lead)
        self.assertTrue(ok)
        self.assertIsNone(err)

        called_args, called_kwargs = mock_put.call_args
        payload = called_kwargs['json']
        values = payload['data']['values']
        self.assertNotIn('company', values)
        self.assertNotIn('company_name', values)



    def test_name_always_sends_all_three_parts(self):
        """Attio 400s the whole record when a name part is missing, so a lead
        with no last name must still send last_name (as an empty string)."""
        from apps.integrations.services.attio_service import _lead_to_attio_properties

        person = Person.objects.create(primary_email="madonna@acme.com", full_name="Madonna")
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email="madonna@acme.com",
            first_name="Madonna",
            last_name="",
        )

        values = _lead_to_attio_properties(lead, ["name", "email_addresses"])
        self.assertEqual(
            values["name"],
            [{"first_name": "Madonna", "last_name": "", "full_name": "Madonna"}],
        )

    def _stale_link_push(self, lead):
        """Push a lead whose stored Attio record 404s; Attio then upserts by email."""
        from apps.integrations.services.attio_service import push_lead_to_attio

        not_found = MagicMock(status_code=404, text='{"code":"not_found"}')
        upserted = MagicMock(status_code=200)
        upserted.json.return_value = {"data": {"id": {"record_id": "attio-new-1"}}}

        conn = Connection.objects.get(workspace=self.workspace, provider_key='attio')
        with patch('apps.integrations.services.attio_service.get_valid_access_token',
                   return_value=('token', None)), \
             patch('apps.integrations.services.attio_service.requests.put',
                   side_effect=[not_found, upserted]) as mock_put:
            ok, err = push_lead_to_attio(
                conn, lead, available_attributes=["name", "email_addresses"],
                slug_map=PROVISIONED_SLUG_MAP,
            )
        self.assertTrue(ok, err)
        self.assertTrue(mock_put.call_args_list[0][0][0].endswith('/records/attio-gone'))
        self.assertEqual(mock_put.call_args_list[1].kwargs['params'], {"matching_attribute": "email_addresses"})
        lead.refresh_from_db()
        return lead

    def test_push_recreates_a_deleted_record_for_a_lead_pushed_elsewhere_first(self):
        lead = Lead.objects.create(
            workspace=self.workspace, person=self.person, email='pat.lee@example.com',
            first_name='Pat', last_name='Lee',
            event_channel='hubspot', matched_crm_id='556377884370',
            raw_payload={'crm_links': {'attio': {'id': 'attio-gone'}}},
        )
        lead = self._stale_link_push(lead)
        self.assertEqual(lead.raw_payload['crm_links']['attio']['id'], 'attio-new-1')
        # The HubSpot link is left alone.
        self.assertEqual(lead.matched_crm_id, '556377884370')
        self.assertEqual(lead.event_channel, 'hubspot')

    def test_push_recreates_a_deleted_record_for_an_attio_lead(self):
        lead = Lead.objects.create(
            workspace=self.workspace, person=self.person, email='pat.lee@example.com',
            first_name='Pat', last_name='Lee',
            event_channel='attio', matched_crm_id='attio-gone',
        )
        lead = self._stale_link_push(lead)
        self.assertEqual(lead.raw_payload['crm_links']['attio']['id'], 'attio-new-1')
        # Inbound sync matches on matched_crm_id, so it must follow the new record.
        self.assertEqual(lead.matched_crm_id, 'attio-new-1')

    def _multi_crm_lead(self):
        """A lead captured in Pana, pushed to HubSpot first and then to Attio."""
        other_event = Event.objects.create(
            workspace=self.workspace, name='Captured Here', owner=self.user,
            start_date='2026-05-01', end_date='2026-05-02',
        )
        return Lead.objects.create(
            workspace=self.workspace, person=self.person, event=other_event,
            source='manual', email='pat.lee@example.com',
            first_name='Pat', last_name='Lee', company='Old Co',
            event_channel='hubspot', matched_crm_id='556377884370',
            raw_payload={'crm_links': {
                'hubspot': {'id': '556377884370'},
                'attio': {'id': 'attio-contact-123'},
            }},
        )

    def _assert_one_lead_still_linked_to_both(self, lead, other_event_id):
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)
        lead.refresh_from_db()
        self.assertEqual(lead.company, 'Acme Text')
        self.assertEqual(lead.event_channel, 'hubspot')
        self.assertEqual(lead.matched_crm_id, '556377884370')
        self.assertEqual(lead.raw_payload['crm_links']['hubspot']['id'], '556377884370')
        self.assertEqual(lead.raw_payload['crm_links']['attio']['id'], 'attio-contact-123')
        self.assertEqual(lead.event_id, other_event_id)

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.post')
    def test_sync_updates_a_lead_also_pushed_to_hubspot_without_duplicating(self, mock_post, mock_get_token):
        mock_get_token.return_value = ('token', None)
        lead = self._multi_crm_lead()

        record = {
            "id": {"record_id": "attio-contact-123"},
            "values": {**ATTIO_RECORD["values"], "company_name": [{"value": "Acme Text"}]},
        }
        query_response = MagicMock(status_code=200)
        query_response.json.return_value = {"data": [record]}
        mock_post.return_value = query_response

        result = sync_contacts_to_leads(self.workspace.id, self.event.id, self.user)

        self.assertEqual((result['created'], result['updated']), (0, 1))
        self._assert_one_lead_still_linked_to_both(lead, lead.event_id)

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.get')
    def test_webhook_updates_a_lead_also_pushed_to_hubspot_without_duplicating(self, mock_get, mock_get_token):
        from apps.integrations.services.attio_service import handle_webhook_events

        mock_get_token.return_value = ('token', None)
        lead = self._multi_crm_lead()

        record_response = MagicMock(status_code=200)
        record_response.json.return_value = {"data": {
            "id": {"record_id": "attio-contact-123"},
            "values": {**ATTIO_RECORD["values"], "company_name": [{"value": "Acme Text"}]},
        }}
        mock_get.return_value = record_response

        conn = Connection.objects.get(workspace=self.workspace, provider_key='attio')
        result = handle_webhook_events(conn, [{
            "event_type": "record.updated",
            "id": {"object_id": "people", "record_id": "attio-contact-123"},
        }])

        self.assertEqual((result['created'], result['updated']), (0, 1))
        self._assert_one_lead_still_linked_to_both(lead, lead.event_id)

    @patch('apps.integrations.services.attio_service.get_valid_access_token')
    @patch('apps.integrations.services.attio_service.requests.get')
    def test_webhook_reads_linkedin_from_the_builtin_attribute(self, mock_get, mock_get_token):
        from apps.integrations.services.attio_service import handle_webhook_events

        mock_get_token.return_value = ('token', None)
        lead = self._multi_crm_lead()

        record_response = MagicMock(status_code=200)
        record_response.json.return_value = {"data": {
            "id": {"record_id": "attio-contact-123"},
            "values": {
                **ATTIO_RECORD["values"],
                "linkedin": [{"value": "https://linkedin.com/in/jane-doe"}],
            },
        }}
        mock_get.return_value = record_response

        conn = Connection.objects.get(workspace=self.workspace, provider_key='attio')
        handle_webhook_events(conn, [{
            "event_type": "record.updated",
            "id": {"object_id": "people", "record_id": "attio-contact-123"},
        }])

        lead.refresh_from_db()
        self.assertEqual(lead.linkedin_url, 'https://linkedin.com/in/jane-doe')
