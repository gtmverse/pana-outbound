"""Tests for Zoho CRM contact count stats, limit selection, and auto-sync."""

import json
from unittest.mock import MagicMock, patch
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework import status

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.credential_resolver import (
    iter_zoho_crm_auto_sync_targets,
    set_zoho_crm_default_sync_event,
)
from apps.integrations.services import zohocrmservice
from apps.leads.models import Lead, LeadActivity, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ZohoCrmSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='zoho-sync@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Sync WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role='admin',
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Expo 2026',
            owner=self.user,
            start_date='2026-06-01',
            end_date='2026-06-02',
        )
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='zoho-crm',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'token', 'refresh_token': 'refresh'},
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.services.zohocrmservice.get_valid_access_token', return_value=('token', None))
    @patch('apps.integrations.services.zohocrmservice.fetch_contacts_page')
    def test_sync_with_limit(self, mock_fetch_page, _mock_token):
        # Mock contacts returned by Zoho CRM: 3 contacts
        mock_contacts = [
            {"id": "c1", "First_Name": "Alice", "Last_Name": "Smith", "Email": "alice@test.com"},
            {"id": "c2", "First_Name": "Bob", "Last_Name": "Jones", "Email": "bob@test.com"},
            {"id": "c3", "First_Name": "Charlie", "Last_Name": "Brown", "Email": "charlie@test.com"},
        ]
        mock_fetch_page.return_value = (mock_contacts, False, None)

        # Call with limit = 2
        result = zohocrmservice.sync_contacts_to_leads(
            workspace_id=str(self.workspace.id),
            event_id=str(self.event.id),
            user=self.user,
            limit=2,
        )

        self.assertEqual(result["created"], 2)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 2)

    @patch('apps.integrations.services.zohocrmservice.get_valid_access_token', return_value=('token', None))
    @patch('apps.integrations.services.zohocrmservice.fetch_contacts_page')
    def test_form_contact_keeps_fields_zoho_did_not_send(self, mock_fetch_page, _mock_token):
        person = Person.objects.create(
            primary_email='jane@example.com',
            full_name='Jane Doe',
        )
        lead = Lead.objects.create(
            workspace=self.workspace,
            workspace_assignment_source='explicit',
            event=self.event,
            person=person,
            source='form',
            first_name='Jane',
            last_name='Doe',
            display_name='Jane Doe',
            email='jane@example.com',
            phone='+15557654321',
            notes='Asked for a follow-up',
            custom_fields_data={'budget': 'Growth'},
            captured_by=self.user,
        )
        mock_fetch_page.return_value = (
            [{"id": "zoho-1", "First_Name": "Jane", "Last_Name": "Doe", "Email": "jane@example.com"}],
            False,
            None,
        )

        result = zohocrmservice.sync_contacts_to_leads(
            workspace_id=str(self.workspace.id),
            event_id=str(self.event.id),
            user=self.user,
        )

        self.assertEqual(result["created"], 0)
        self.assertEqual(result["updated"], 1)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)
        lead.refresh_from_db()
        self.assertEqual(lead.phone, '+15557654321')
        self.assertEqual(lead.notes, 'Asked for a follow-up')
        self.assertEqual(lead.custom_fields_data.get('budget'), 'Growth')
        self.assertEqual(lead.source, 'form')
        activity = LeadActivity.objects.get(lead=lead, action='lead_updated')
        self.assertIn('Zoho', activity.details)
        self.assertNotIn('phone', activity.changes)
        self.assertNotIn('notes', activity.changes)

    @patch('apps.integrations.services.zohocrmservice.get_valid_access_token', return_value=('token', None))
    @patch('requests.get')
    @patch('apps.integrations.services.zohocrmservice.fetch_contacts_page')
    def test_get_contact_stats(self, mock_fetch_page, mock_get, _mock_token):
        # Mock count endpoint returning total = 5
        mock_count_resp = MagicMock()
        mock_count_resp.status_code = 200
        mock_count_resp.json.return_value = {"count": "5"}
        mock_get.return_value = mock_count_resp

        # Mock first page contact fetch returning 3 contacts (2 with email, 1 without)
        mock_contacts = [
            {"Email": "alice@test.com"},
            {"Email": "bob@test.com"},
            {"Email": ""},
        ]
        mock_fetch_page.return_value = (mock_contacts, False, None)

        from apps.integrations.services.credential_resolver import resolve_zoho_crm_auth
        auth = resolve_zoho_crm_auth(self.workspace.id)
        
        stats, err = zohocrmservice.get_contact_stats(auth)

        self.assertIsNone(err)
        self.assertEqual(stats["total_contacts"], 5)
        # 2 out of 3 fetched had email -> 66% ratio -> 66% of 5 is 3 estimated
        self.assertEqual(stats["has_email_contacts"], 3)

    def test_set_zoho_crm_default_sync_event(self):
        set_zoho_crm_default_sync_event(self.connection, self.event)
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.config['default_sync_event_id'], str(self.event.id))

    def test_iter_zoho_crm_auto_sync_targets(self):
        set_zoho_crm_default_sync_event(self.connection, self.event)
        targets = list(iter_zoho_crm_auto_sync_targets())
        self.assertEqual(len(targets), 1)
        self.assertEqual(targets[0].workspace_id, self.workspace.id)
        self.assertEqual(targets[0].event_id, str(self.event.id))

    @patch('apps.integrations.services.zohocrmservice.get_valid_access_token', return_value=('token', None))
    @patch('requests.get')
    @patch('apps.integrations.services.zohocrmservice.fetch_contacts_page')
    def test_zoho_stats_api_view(self, mock_fetch_page, mock_get, _mock_token):
        mock_count_resp = MagicMock()
        mock_count_resp.status_code = 200
        mock_count_resp.json.return_value = {"count": "4"}
        mock_get.return_value = mock_count_resp

        mock_contacts = [{"Email": "alice@test.com"}]
        mock_fetch_page.return_value = (mock_contacts, False, None)

        url = f"/api/v1/integrations/zoho/stats/?workspace_id={self.workspace.id}"
        response = self.client.get(url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["total_contacts"], 4)
        self.assertEqual(response.data["has_email_contacts"], 4)
