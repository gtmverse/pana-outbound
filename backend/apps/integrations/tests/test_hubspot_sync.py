"""Tests for HubSpot contact → lead sync deduplication."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.hubspot_service import sync_contacts_to_leads
from apps.leads.models import Lead, LeadActivity, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

HUBSPOT_CONTACT = {
    'id': 'hs-contact-123',
    'properties': {
        'firstname': 'Pat',
        'lastname': 'Lee',
        'email': 'pat.lee@example.com',
        'company': 'Acme',
    },
}


class HubSpotSyncDedupTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='hubspot-sync@test.com',
            password='secret123',
        )
        self.workspace_a = Workspace.objects.create(name='Workspace A')
        self.workspace_b = Workspace.objects.create(name='Workspace B')
        for ws in (self.workspace_a, self.workspace_b):
            WorkspaceMembership.objects.create(
                workspace=ws,
                user=self.user,
                is_active=True,
            )
            Connection.objects.create(
                workspace=ws,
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

        self.event_a1 = Event.objects.create(
            workspace=self.workspace_a,
            name='Summit A1',
            owner=self.user,
            start_date='2026-06-01',
            end_date='2026-06-02',
        )
        self.event_a2 = Event.objects.create(
            workspace=self.workspace_a,
            name='Summit A2',
            owner=self.user,
            start_date='2026-07-01',
            end_date='2026-07-02',
        )
        self.event_b1 = Event.objects.create(
            workspace=self.workspace_b,
            name='Summit B1',
            owner=self.user,
            start_date='2026-08-01',
            end_date='2026-08-02',
        )

        self.person = Person.objects.create(
            primary_email='pat.lee@example.com',
            full_name='Pat Lee',
        )

    def _sync(self, workspace, event):
        with patch(
            'apps.integrations.services.hubspot_service.get_valid_access_token',
            return_value=('token', None),
        ), patch(
            'apps.integrations.services.hubspot_service.fetch_contacts_page',
            return_value=([HUBSPOT_CONTACT], None, None),
        ):
            return sync_contacts_to_leads(workspace.id, event.id, self.user)

    def test_same_workspace_different_event_updates_existing_lead(self):
        Lead.objects.create(
            workspace=self.workspace_a,
            workspace_assignment_source='explicit',
            event=self.event_a1,
            person=self.person,
            source='crm',
            matched_crm_id='hs-contact-123',
            first_name='Pat',
            last_name='Lee',
            display_name='Pat Lee',
            email='pat.lee@example.com',
            captured_by=self.user,
        )

        result = self._sync(self.workspace_a, self.event_a2)

        self.assertEqual(result['created'], 0)
        self.assertEqual(result['updated'], 1)
        self.assertEqual(
            Lead.objects.filter(
                workspace=self.workspace_a,
                matched_crm_id='hs-contact-123',
            ).count(),
            1,
        )
        lead = Lead.objects.get(
            workspace=self.workspace_a,
            matched_crm_id='hs-contact-123',
        )
        self.assertEqual(lead.event_id, self.event_a2.id)

    def test_form_contact_keeps_fields_hubspot_did_not_send(self):
        form_event = self.event_a1
        lead = Lead.objects.create(
            workspace=self.workspace_a,
            workspace_assignment_source='explicit',
            event=form_event,
            person=self.person,
            source='form',
            first_name='Jane',
            last_name='Doe',
            display_name='Jane Doe',
            email='pat.lee@example.com',
            phone='+15550001111',
            notes='Met at the booth',
            company='Form Co',
            custom_fields_data={'budget': 'Enterprise'},
            captured_by=self.user,
        )

        result = self._sync(self.workspace_a, self.event_a2)

        self.assertEqual(result['created'], 0)
        self.assertEqual(result['updated'], 1)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace_a).count(), 1)
        lead.refresh_from_db()
        self.assertEqual(lead.phone, '+15550001111')
        self.assertEqual(lead.notes, 'Met at the booth')
        self.assertEqual(lead.custom_fields_data.get('budget'), 'Enterprise')
        self.assertEqual(lead.source, 'form')
        self.assertEqual(lead.event_id, form_event.id)
        self.assertEqual(lead.first_name, 'Pat')
        self.assertEqual(lead.last_name, 'Lee')
        self.assertEqual(lead.company, 'Acme')
        activity = LeadActivity.objects.get(lead=lead, action='lead_updated')
        self.assertIn('HubSpot', activity.details)
        self.assertNotIn('phone', activity.changes)
        self.assertNotIn('notes', activity.changes)
        self.assertEqual(activity.changes['company']['old'], 'Form Co')
        self.assertEqual(activity.changes['company']['new'], 'Acme')

    def test_cross_workspace_creates_separate_leads(self):
        Lead.objects.create(
            workspace=self.workspace_a,
            workspace_assignment_source='explicit',
            event=self.event_a1,
            person=self.person,
            source='crm',
            matched_crm_id='hs-contact-123',
            first_name='Pat',
            last_name='Lee',
            display_name='Pat Lee',
            email='pat.lee@example.com',
            captured_by=self.user,
        )

        result = self._sync(self.workspace_b, self.event_b1)

        self.assertEqual(result['created'], 1)
        self.assertEqual(result['updated'], 0)
        self.assertEqual(
            Lead.objects.filter(matched_crm_id='hs-contact-123').count(),
            2,
        )
        self.assertTrue(
            Lead.objects.filter(
                workspace=self.workspace_b,
                matched_crm_id='hs-contact-123',
            ).exists()
        )

    def test_legacy_crm_email_match_in_workspace_gets_matched_crm_id(self):
        Lead.objects.create(
            workspace=self.workspace_a,
            workspace_assignment_source='explicit',
            event=self.event_a1,
            person=self.person,
            source='crm',
            matched_crm_id='',
            first_name='Pat',
            last_name='Lee',
            display_name='Pat Lee',
            email='pat.lee@example.com',
            captured_by=self.user,
        )

        result = self._sync(self.workspace_a, self.event_a1)

        self.assertEqual(result['created'], 0)
        self.assertEqual(result['updated'], 1)
        lead = Lead.objects.get(workspace=self.workspace_a, email='pat.lee@example.com')
        self.assertEqual(lead.matched_crm_id, 'hs-contact-123')
        self.assertEqual(
            Lead.objects.filter(workspace=self.workspace_a, source='crm').count(),
            1,
        )

    def test_skip_existing_option_skips_already_synced_leads(self):
        Lead.objects.create(
            workspace=self.workspace_a,
            workspace_assignment_source='explicit',
            event=self.event_a1,
            person=self.person,
            source='crm',
            matched_crm_id='hs-contact-123',
            first_name='Pat',
            last_name='Lee',
            display_name='Pat Lee',
            email='pat.lee@example.com',
            captured_by=self.user,
        )

        with patch(
            'apps.integrations.services.hubspot_service.get_valid_access_token',
            return_value=('token', None),
        ), patch(
            'apps.integrations.services.hubspot_service.fetch_contacts_page',
            return_value=([HUBSPOT_CONTACT], None, None),
        ):
            result = sync_contacts_to_leads(
                self.workspace_a.id,
                self.event_a1.id,
                self.user,
                skip_existing=True,
            )

        self.assertEqual(result['created'], 0)
        self.assertEqual(result['updated'], 0)
        self.assertEqual(result['skipped'], 1)

    def test_since_timestamp_filter_passed_to_fetch_contacts_page(self):
        since_dt = timezone.now() - timedelta(days=1)
        with patch(
            'apps.integrations.services.hubspot_service.get_valid_access_token',
            return_value=('token', None),
        ), patch(
            'apps.integrations.services.hubspot_service.fetch_contacts_page',
            return_value=([HUBSPOT_CONTACT], None, None),
        ) as mock_fetch:
            sync_contacts_to_leads(
                self.workspace_a.id,
                self.event_a1.id,
                self.user,
                since=since_dt,
            )
            mock_fetch.assert_called_once()
            args, kwargs = mock_fetch.call_args
            self.assertEqual(args, ('token',))
            self.assertEqual(kwargs['since'], since_dt)
            self.assertEqual(kwargs['limit'], 100)
            self.assertIsNone(kwargs['after'])
            # Custom and sync-only properties are requested alongside the standard ones.
            self.assertIn('event_lead_tags', kwargs['properties'])
            self.assertIn('lifecyclestage', kwargs['properties'])

    def test_selective_sync_filters_by_selected_ids(self):
        contact2 = {
            'id': 'hs-contact-456',
            'properties': {
                'firstname': 'Alex',
                'lastname': 'Smith',
                'email': 'alex.smith@example.com',
                'company': 'Beta',
            },
        }

        with patch(
            'apps.integrations.services.hubspot_service.get_valid_access_token',
            return_value=('token', None),
        ), patch(
            'apps.integrations.services.hubspot_service.fetch_contacts_page',
            return_value=([HUBSPOT_CONTACT, contact2], None, None),
        ):
            result = sync_contacts_to_leads(
                self.workspace_a.id,
                self.event_a1.id,
                self.user,
                selected_ids=['hs-contact-456'],
            )

        self.assertEqual(result['created'], 1)
        self.assertEqual(result['updated'], 0)
        self.assertTrue(
            Lead.objects.filter(
                workspace=self.workspace_a,
                matched_crm_id='hs-contact-456',
            ).exists()
        )
        self.assertFalse(
            Lead.objects.filter(
                workspace=self.workspace_a,
                matched_crm_id='hs-contact-123',
            ).exists()
        )

