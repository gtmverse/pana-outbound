"""Tests for app → Microsoft Dynamics 365 lead push (create, link, update)."""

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
from apps.integrations.services.microsoft_dynamics_365_service import push_lead_to_dynamics, push_leads_to_microsoft_dynamics_365
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class MicrosoftDynamics365PushTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='dynamics-push@test.com',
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
        self.integration.resource_url = "https://myorg.crm.dynamics.com"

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

    @patch('apps.integrations.services.microsoft_dynamics_365_service.get_valid_access_token', return_value=('token', None))
    @patch('requests.patch')
    def test_push_updates_existing_contact(self, mock_patch, _mock_token):
        lead = self._lead(matched_crm_id='dyn-99', event_channel='microsoft-dynamics-365')

        mock_resp = MagicMock()
        mock_resp.status_code = 204
        mock_patch.return_value = mock_resp

        ok, err = push_lead_to_dynamics(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        mock_patch.assert_called_once()

    @patch('apps.integrations.services.microsoft_dynamics_365_service.get_valid_access_token', return_value=('token', None))
    @patch('requests.get')
    @patch('requests.post')
    def test_push_creates_contact_when_no_crm_id(self, mock_post, mock_get, _mock_token):
        lead = self._lead(matched_crm_id='', event_channel='')

        mock_search_resp = MagicMock()
        mock_search_resp.status_code = 204
        mock_get.return_value = mock_search_resp

        mock_create_resp = MagicMock()
        mock_create_resp.status_code = 201
        mock_create_resp.json.return_value = {
            "contactid": "dyn-new-123"
        }
        mock_post.return_value = mock_create_resp

        ok, err = push_lead_to_dynamics(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        lead.refresh_from_db()
        self.assertEqual(lead.matched_crm_id, 'dyn-new-123')
        self.assertEqual(lead.event_channel, 'microsoft-dynamics-365')

    @patch('apps.integrations.services.microsoft_dynamics_365_service.get_valid_access_token', return_value=('token', None))
    @patch('requests.get')
    @patch('requests.patch')
    def test_push_links_existing_contact_by_email(self, mock_patch, mock_get, _mock_token):
        lead = self._lead(matched_crm_id='', event_channel='')

        mock_search_resp = MagicMock()
        mock_search_resp.status_code = 200
        mock_search_resp.json.return_value = {
            "value": [{"contactid": "dyn-existing-999"}]
        }
        mock_get.return_value = mock_search_resp

        mock_patch_resp = MagicMock()
        mock_patch_resp.status_code = 204
        mock_patch.return_value = mock_patch_resp

        ok, err = push_lead_to_dynamics(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        lead.refresh_from_db()
        self.assertEqual(lead.matched_crm_id, 'dyn-existing-999')
        self.assertEqual(lead.event_channel, 'microsoft-dynamics-365')

    @patch('apps.integrations.services.microsoft_dynamics_365_service.push_lead_to_dynamics')
    def test_bulk_push_api_endpoint(self, mock_push_lead):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='microsoft-dynamics-365',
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
        url = f"/api/v1/{self.workspace.id}/leads/bulk-push-microsoft-dynamics-365/"
        response = self.client.post(url, data=payload, format='json')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['pushed'], 2)
        self.assertEqual(response.data['failed'], 0)
        self.assertEqual(response.data['skipped'], 0)

    @patch('apps.integrations.services.microsoft_dynamics_365_service.push_lead_to_dynamics')
    @patch('apps.integrations.services.credential_resolver.resolve_microsoft_dynamics_365_auth')
    def test_push_leads_allows_other_crm_linked_leads(self, mock_resolve, mock_push):
        mock_resolve.return_value = self.integration
        mock_push.return_value = (True, None)
        lead = self._lead(
            email="hub@test.com",
            first_name="Hub",
            event_channel="hubspot",
            matched_crm_id="999",
        )

        result = push_leads_to_microsoft_dynamics_365(str(self.workspace.id), [str(lead.id)])

        self.assertEqual(result["skipped"], 0)
        self.assertEqual(result["pushed"], 1)
        mock_push.assert_called_once()
