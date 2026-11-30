"""Tests for app → HubSpot lead push (create, link, update)."""

import json
from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.hubspot_service import push_lead_to_hubspot, push_leads_to_hubspot
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class HubSpotMissingPropertyParserTests(SimpleTestCase):
    def test_parse_missing_property_from_escaped_hubspot_error(self):
        from apps.integrations.services.hubspot_service import parse_missing_hubspot_property_names

        err_text = json.dumps({
            "status": "error",
            "message": "Property values were not valid: " + json.dumps([{
                "isValid": False,
                "message": 'Property "event_name" does not exist',
                "error": "PROPERTY_DOESNT_EXIST",
                "name": "event_name",
                "localizedErrorMessage": 'Property "event_name" does not exist',
                "portalId": 246716992,
            }]),
        })
        names = parse_missing_hubspot_property_names(err_text)
        self.assertIn("event_name", names)
        self.assertNotIn("event", names)

    def test_drop_rejected_keeps_standard_contact_fields(self):
        from apps.integrations.services.hubspot_service import drop_rejected_hubspot_properties

        err_text = json.dumps({
            "status": "error",
            "message": "Property values were not valid: " + json.dumps([
                {
                    "isValid": False,
                    "message": 'Property "event_name" does not exist',
                    "error": "PROPERTY_DOESNT_EXIST",
                    "name": "event_name",
                    "portalId": 246716992,
                },
                {
                    "isValid": False,
                    "message": 'Property "event" does not exist',
                    "error": "PROPERTY_DOESNT_EXIST",
                    "name": "event",
                    "portalId": 246716992,
                },
            ]),
        })
        stripped = drop_rejected_hubspot_properties(
            {
                "email": "a@b.com",
                "firstname": "A",
                "event_name": "Summit",
                "event": "Summit",
            },
            err_text,
        )
        self.assertEqual(stripped, {"email": "a@b.com", "firstname": "A"})


class HubSpotNameMappingTests(SimpleTestCase):
    def test_display_name_fills_missing_first_and_last(self):
        from apps.integrations.services.hubspot_service import _lead_to_hubspot_properties

        lead = MagicMock()
        lead.first_name = ""
        lead.last_name = ""
        lead.display_name = "Mathi Ganesh"
        lead.email = "mathi@summit.com"
        lead.phone = None
        lead.company = "Summit"
        lead.job_title = None
        lead.event_name = ""
        lead.event = None
        lead.assigned_to = None
        lead.assigned_to_id = None

        props = _lead_to_hubspot_properties(lead)
        self.assertEqual(props["firstname"], "Mathi")
        self.assertEqual(props["lastname"], "Ganesh")
        self.assertEqual(props["email"], "mathi@summit.com")
        self.assertEqual(props["company"], "Summit")


class HubSpotPushTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='hubspot-push@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Push WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Summit',
            owner=self.user,
            start_date='2026-06-01',
            end_date='2026-06-02',
        )
        self.person = Person.objects.create(
            primary_email='new.lead@example.com',
            full_name='New Lead',
        )
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={
                'access_token': 'token',
                'refresh_token': 'refresh',
            },
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        self.integration = MagicMock()

    def _lead(self, **kwargs):
        defaults = {
            'workspace': self.workspace,
            'workspace_assignment_source': 'explicit',
            'event': self.event,
            'person': self.person,
            'source': 'manual',
            'first_name': 'New',
            'last_name': 'Lead',
            'display_name': 'New Lead',
            'email': 'new.lead@example.com',
            'company': 'Acme',
            'captured_by': self.user,
        }
        defaults.update(kwargs)
        from django.db.models.signals import post_save
        from apps.leads.signals import sync_lead_to_hubspot
        post_save.disconnect(sync_lead_to_hubspot, sender="leads.Lead")
        try:
            return Lead.objects.create(**defaults)
        finally:
            post_save.connect(sync_lead_to_hubspot, sender="leads.Lead")

    @patch('apps.integrations.services.hubspot_service.get_valid_access_token', return_value=('token', None))
    @patch('apps.integrations.services.hubspot_service._patch_hubspot_contact', return_value=(True, None))
    def test_push_updates_existing_contact(self, mock_patch, _mock_token):
        lead = self._lead(matched_crm_id='hs-99', event_channel='hubspot')

        ok, err = push_lead_to_hubspot(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        mock_patch.assert_called_once()

    @patch('apps.integrations.services.hubspot_service.get_valid_access_token', return_value=('token', None))
    @patch('apps.integrations.services.hubspot_service._create_hubspot_contact', return_value=('hs-new-1', None))
    @patch(
        'apps.integrations.services.hubspot_service.search_hubspot_contact_id_by_email',
        return_value=(None, None),
    )
    def test_push_creates_contact_when_no_crm_id(self, _mock_search, mock_create, _mock_token):
        lead = self._lead(matched_crm_id='', event_channel='')

        ok, err = push_lead_to_hubspot(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        mock_create.assert_called_once()
        lead.refresh_from_db()
        self.assertEqual(lead.matched_crm_id, 'hs-new-1')
        self.assertEqual(lead.event_channel, 'hubspot')

    @patch('apps.integrations.services.hubspot_service.get_valid_access_token', return_value=('token', None))
    @patch('apps.integrations.services.hubspot_service._patch_hubspot_contact', return_value=(True, None))
    @patch(
        'apps.integrations.services.hubspot_service.search_hubspot_contact_id_by_email',
        return_value=('hs-existing', None),
    )
    @patch('apps.integrations.services.hubspot_service._create_hubspot_contact')
    def test_push_links_existing_contact_by_email(self, mock_create, _mock_search, mock_patch, _mock_token):
        lead = self._lead(matched_crm_id='', event_channel='')

        ok, err = push_lead_to_hubspot(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        mock_create.assert_not_called()
        mock_patch.assert_called_once()
        lead.refresh_from_db()
        self.assertEqual(lead.matched_crm_id, 'hs-existing')

    @patch('apps.integrations.services.hubspot_service.get_valid_access_token', return_value=('token', None))
    @patch('apps.integrations.services.hubspot_service._create_hubspot_contact', return_value=('hs-new-404', None))
    @patch(
        'apps.integrations.services.hubspot_service.search_hubspot_contact_id_by_email',
        return_value=(None, None),
    )
    @patch(
        'apps.integrations.services.hubspot_service._patch_hubspot_contact',
        return_value=(False, 'HTTP 404: {"status":"error","message":"resource not found"}'),
    )
    def test_push_recreates_contact_when_crm_id_is_stale(
        self, mock_patch, _mock_search, mock_create, _mock_token
    ):
        lead = self._lead(matched_crm_id='536590560974', event_channel='hubspot')

        ok, err = push_lead_to_hubspot(self.integration, lead)

        self.assertTrue(ok, err)
        mock_create.assert_called_once()
        lead.refresh_from_db()
        self.assertEqual(lead.raw_payload['crm_links']['hubspot']['id'], 'hs-new-404')

    @patch('apps.integrations.services.hubspot_service.get_valid_access_token', return_value=('token', None))
    def test_push_requires_email_to_create(self, _mock_token):
        lead = self._lead(email=None, matched_crm_id='')

        ok, err = push_lead_to_hubspot(self.integration, lead)

        self.assertFalse(ok)
        self.assertIn('Email', err or '')

    @patch('apps.integrations.services.hubspot_service.get_valid_access_token', return_value=('token', None))
    @patch('apps.integrations.services.hubspot_service._patch_hubspot_contact', return_value=(True, None))
    def test_push_includes_event_field(self, mock_patch, _mock_token):
        lead = self._lead(matched_crm_id='hs-100', event_channel='hubspot', event_name='Tech Summit 2026')

        ok, err = push_lead_to_hubspot(self.integration, lead)

        self.assertTrue(ok)
        mock_patch.assert_called_once()
        _token, _lead, _crm_id, props = mock_patch.call_args[0]
        self.assertEqual(props['event_name'], 'Tech Summit 2026')
        # The legacy duplicate "event" property is no longer written.
        self.assertNotIn('event', props)

    @patch("apps.integrations.services.hubspot_service.get_valid_access_token", return_value=("token", None))
    @patch("apps.integrations.services.hubspot_service.requests.patch")
    def test_push_retries_without_missing_event_name_property(self, mock_patch, _mock_token):
        lead = self._lead(
            matched_crm_id="hs-100",
            event_channel="hubspot",
            event_name="Tech Summit 2026",
        )
        missing_event_name = json.dumps({
            "status": "error",
            "message": "Property values were not valid: " + json.dumps([
                {
                    "isValid": False,
                    "message": 'Property "event_name" does not exist',
                    "error": "PROPERTY_DOESNT_EXIST",
                    "name": "event_name",
                    "localizedErrorMessage": 'Property "event_name" does not exist',
                    "portalId": 246716992,
                },
                {
                    "isValid": False,
                    "message": 'Property "event" does not exist',
                    "error": "PROPERTY_DOESNT_EXIST",
                    "name": "event",
                    "portalId": 246716992,
                },
            ]),
        })
        fail = MagicMock(status_code=400, text=missing_event_name)
        success = MagicMock(status_code=200, text="{}")
        mock_patch.side_effect = [fail, success]

        ok, err = push_lead_to_hubspot(self.integration, lead)

        self.assertTrue(ok, err)
        self.assertEqual(mock_patch.call_count, 2)
        first_props = mock_patch.call_args_list[0].kwargs["json"]["properties"]
        retry_props = mock_patch.call_args_list[1].kwargs["json"]["properties"]
        self.assertIn("event_name", first_props)
        self.assertNotIn("event_name", retry_props)
        self.assertNotIn("event", retry_props)
        self.assertEqual(retry_props.get("email"), "new.lead@example.com")

    @patch('apps.integrations.services.hubspot_service._patch_hubspot_contact', return_value=(True, None))
    @patch('apps.integrations.services.hubspot_service._get_hubspot_owner_id_by_email', return_value='owner-123')
    @patch('apps.integrations.services.hubspot_service.get_valid_access_token', return_value=('token', None))
    def test_push_includes_owner_field(self, mock_token, mock_owner, mock_patch):
        rep_user = User.objects.create_user(email='rep@example.com', password='secret123')
        lead = self._lead(matched_crm_id='hs-100', event_channel='hubspot', assigned_to=rep_user)

        ok, err = push_lead_to_hubspot(self.integration, lead)

        self.assertTrue(ok, f"Error: {err}")
        mock_owner.assert_called_once_with('token', 'rep@example.com', owner_cache=None)
        mock_patch.assert_called_once()
        _token, _lead, _crm_id, props = mock_patch.call_args[0]
        self.assertEqual(props['hubspot_owner_id'], 'owner-123')

    @patch('apps.integrations.services.hubspot_service.get_valid_access_token', return_value=('token', None))
    def test_bulk_push_skips_leads_without_email(self, _mock_token):
        lead = self._lead(email=None, matched_crm_id='')

        result = push_leads_to_hubspot(str(self.workspace.id), [str(lead.id)])

        self.assertEqual(result['pushed'], 0)
        self.assertEqual(result['failed'], 0)
        self.assertEqual(result['skipped'], 1)
        self.assertIn('no email', result['message'].lower())
        row = result['results'][0]
        self.assertTrue(row['skipped'])
        self.assertEqual(row['skip_reason'], 'no_email')


class HubSpotPushSignalTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='hubspot-signal@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Signal WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={
                'access_token': 'token',
                'refresh_token': 'refresh',
            },
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Summit',
            owner=self.user,
            start_date='2026-06-01',
            end_date='2026-06-02',
        )
        self.person = Person.objects.create(
            primary_email='signal.lead@example.com',
            full_name='Signal Lead',
        )

    @patch('apps.integrations.services.hubspot_service.push_lead_to_hubspot', return_value=(True, None))
    def test_manual_lead_save_triggers_hubspot_push(self, mock_push):
        Lead.objects.create(
            workspace=self.workspace,
            workspace_assignment_source='explicit',
            event=self.event,
            person=self.person,
            source='manual',
            first_name='Signal',
            last_name='Lead',
            display_name='Signal Lead',
            email='signal.lead@example.com',
            captured_by=self.user,
        )

        mock_push.assert_called_once()
