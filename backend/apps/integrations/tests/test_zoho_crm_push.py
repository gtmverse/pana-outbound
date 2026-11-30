"""Tests for app → Zoho CRM lead push (create, link, update)."""

import json
from datetime import timedelta
from unittest.mock import MagicMock, patch

import requests
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.zohocrmservice import push_lead_to_zoho, push_leads_to_zoho_crm
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ZohoCrmPushTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='zoho-push@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Push WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role='admin',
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
        self.integration = MagicMock()
        self.integration.api_domain = "https://www.zohoapis.com"

        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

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
        return Lead.objects.create(**defaults)

    @patch('apps.integrations.services.zohocrmservice.get_valid_access_token', return_value=('token', None))
    @patch('requests.put')
    def test_push_updates_existing_contact(self, mock_put, _mock_token):
        lead = self._lead(matched_crm_id='zoho-99', event_channel='zoho-crm')

        # Mock successful PUT response
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "data": [{"status": "success", "code": "SUCCESS", "message": "record updated"}]
        }
        mock_put.return_value = mock_resp

        ok, err = push_lead_to_zoho(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        mock_put.assert_called_once()

    @patch('apps.integrations.services.zohocrmservice.get_valid_access_token', return_value=('token', None))
    @patch('requests.get')
    @patch('requests.post')
    def test_push_creates_contact_when_no_crm_id(self, mock_post, mock_get, _mock_token):
        lead = self._lead(matched_crm_id='', event_channel='')

        # Mock search response (204 No Content -> not found)
        mock_search_resp = MagicMock()
        mock_search_resp.status_code = 204
        mock_get.return_value = mock_search_resp

        # Mock successful POST response
        mock_create_resp = MagicMock()
        mock_create_resp.status_code = 201
        mock_create_resp.json.return_value = {
            "data": [{"status": "success", "code": "SUCCESS", "details": {"id": "zoho-new-123"}}]
        }
        mock_post.return_value = mock_create_resp

        ok, err = push_lead_to_zoho(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        lead.refresh_from_db()
        self.assertEqual(lead.matched_crm_id, 'zoho-new-123')
        self.assertEqual(lead.event_channel, 'zoho-crm')

    @patch('apps.integrations.services.zohocrmservice.get_valid_access_token', return_value=('token', None))
    @patch('requests.get')
    @patch('requests.put')
    def test_push_links_existing_contact_by_email(self, mock_put, mock_get, _mock_token):
        lead = self._lead(matched_crm_id='', event_channel='')

        # Mock search response (200 OK -> found)
        mock_search_resp = MagicMock()
        mock_search_resp.status_code = 200
        mock_search_resp.json.return_value = {
            "data": [{"id": "zoho-existing-999"}]
        }
        mock_get.return_value = mock_search_resp

        # Mock PUT response
        mock_put_resp = MagicMock()
        mock_put_resp.status_code = 200
        mock_put_resp.json.return_value = {
            "data": [{"status": "success", "code": "SUCCESS", "message": "record updated"}]
        }
        mock_put.return_value = mock_put_resp

        ok, err = push_lead_to_zoho(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        lead.refresh_from_db()
        self.assertEqual(lead.matched_crm_id, 'zoho-existing-999')
        self.assertEqual(lead.event_channel, 'zoho-crm')

    @patch('apps.integrations.services.zohocrmservice.push_lead_to_zoho')
    def test_bulk_push_api_endpoint(self, mock_push_lead):
        # Setup Connection
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='zoho-crm',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'token', 'refresh_token': 'refresh'},
            expires_at=timezone.now() + timedelta(hours=1),
        )

        lead_1 = self._lead()
        lead_2 = self._lead(email='lead2@example.com')

        mock_push_lead.return_value = (True, None)

        payload = {
            "lead_ids": [str(lead_1.id), str(lead_2.id)]
        }
        url = f"/api/v1/{self.workspace.id}/leads/bulk-push-zoho-crm/"
        response = self.client.post(url, data=payload, format='json')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['pushed'], 2)
        self.assertEqual(response.data['failed'], 0)
        self.assertEqual(response.data['skipped'], 0)

    @patch('apps.integrations.services.zohocrmservice.push_lead_to_zoho')
    @patch('apps.integrations.services.credential_resolver.resolve_zoho_crm_auth')
    def test_push_leads_allows_other_crm_linked_leads(self, mock_resolve, mock_push):
        mock_resolve.return_value = self.integration
        mock_push.return_value = (True, None)
        lead = self._lead(
            email="hub@test.com",
            first_name="Hub",
            event_channel="hubspot",
            matched_crm_id="999",
        )

        result = push_leads_to_zoho_crm(str(self.workspace.id), [str(lead.id)])

        self.assertEqual(result["skipped"], 0)
        self.assertEqual(result["pushed"], 1)
        mock_push.assert_called_once()
