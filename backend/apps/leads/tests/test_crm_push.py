"""Tests for generic CRM push registry and views."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.services.crm_push import get_crm_push_handler, supported_crm_push_providers
from apps.leads.services.person_merge import get_or_create_person_by_email
from apps.leads.models import Lead
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CrmPushRegistryTests(TestCase):
    def test_supported_providers(self):
        providers = supported_crm_push_providers()
        self.assertIn("hubspot", providers)
        self.assertIn("pipedrive", providers)

    def test_unknown_provider_returns_none(self):
        self.assertIsNone(get_crm_push_handler("zoho"))

    def test_resolves_hubspot_handler(self):
        handler = get_crm_push_handler("hubspot")
        self.assertIsNotNone(handler)
        self.assertEqual(handler.__name__, "push_leads_to_hubspot")


class CrmPushViewTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="crm-push@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="CRM Push WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role="admin"
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name="Event",
        )
        person, _ = get_or_create_person_by_email(
            "lead@test.com",
            defaults={"full_name": "Lead"},
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=person,
            email="lead@test.com",
            captured_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_unsupported_provider_returns_400(self):
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/push-crm/zoho/"
        response = self.client.post(url)
        self.assertEqual(response.status_code, 400)
        self.assertIn("supported_providers", response.data)

    @patch("apps.integrations.services.pipedrive_service.push_leads_to_pipedrive")
    def test_generic_pipedrive_route(self, mock_push):
        mock_push.return_value = {
            "pushed": 1,
            "failed": 0,
            "skipped": 0,
            "results": [{"lead_id": str(self.lead.id), "ok": True, "skipped": False, "error": ""}],
            "message": "Pushed 1 lead(s) to Pipedrive.",
        }
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/push-crm/pipedrive/"
        response = self.client.post(url)
        self.assertEqual(response.status_code, 200)
        mock_push.assert_called_once_with(
            str(self.workspace.id),
            [str(self.lead.id)],
            user=self.user,
        )

    @patch("apps.integrations.services.hubspot_service.push_leads_to_hubspot")
    def test_legacy_hubspot_route(self, mock_push):
        mock_push.return_value = {
            "pushed": 1,
            "failed": 0,
            "skipped": 0,
            "results": [{"lead_id": str(self.lead.id), "ok": True, "skipped": False, "error": ""}],
            "message": "Pushed 1 lead(s) to HubSpot.",
        }
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/push-hubspot/"
        response = self.client.post(url)
        self.assertEqual(response.status_code, 200)
        mock_push.assert_called_once_with(
            str(self.workspace.id),
            [str(self.lead.id)],
            user=self.user,
        )
