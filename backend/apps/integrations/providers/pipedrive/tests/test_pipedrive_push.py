"""Tests for HubSpot-style Pipedrive lead push."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.integrations.services import pipedrive_service
from apps.leads.models import Lead
from apps.leads.services.person_merge import get_or_create_person_by_email
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class PipedrivePushTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="pd-push@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="PD Push WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role="admin"
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name="Demo Event",
        )
        self.integration = MagicMock()
        self.integration.workspace_id = self.workspace.id

    def _lead(self, **kwargs):
        email = kwargs.pop("email", "lead@test.com")
        person, _ = get_or_create_person_by_email(
            email,
            defaults={"full_name": kwargs.get("first_name") or email},
        )
        return Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=person,
            email=email,
            captured_by=self.user,
            **kwargs,
        )

    @patch("apps.integrations.services.pipedrive_service.push_lead_to_pipedrive")
    @patch("apps.integrations.services.credential_resolver.resolve_pipedrive_auth")
    def test_push_leads_allows_hubspot_linked_leads(self, mock_resolve, mock_push):
        mock_resolve.return_value = self.integration
        mock_push.return_value = (True, None)
        lead = self._lead(
            email="hub@test.com",
            first_name="Hub",
            event_channel="hubspot",
            matched_crm_id="999",
        )

        result = pipedrive_service.push_leads_to_pipedrive(self.workspace.id, [str(lead.id)])

        self.assertEqual(result["skipped"], 0)
        self.assertEqual(result["pushed"], 1)
        mock_push.assert_called_once()

    @patch("apps.integrations.services.pipedrive_service.push_lead_to_pipedrive")
    @patch("apps.integrations.services.credential_resolver.resolve_pipedrive_auth")
    def test_push_leads_calls_push_for_unlinked_lead(self, mock_resolve, mock_push):
        mock_resolve.return_value = self.integration
        mock_push.return_value = (True, None)
        lead = self._lead(email="new@test.com", first_name="New")
        mock_push.reset_mock()

        result = pipedrive_service.push_leads_to_pipedrive(self.workspace.id, [str(lead.id)])

        self.assertEqual(result["pushed"], 1)
        mock_push.assert_called_once()

    @patch("apps.integrations.services.pipedrive_service._create_pipedrive_person")
    @patch("apps.integrations.services.pipedrive_service.search_pipedrive_person_id_by_email")
    @patch("apps.integrations.services.pipedrive_service.get_valid_access_token")
    def test_push_lead_creates_person_when_missing(
        self, mock_token, mock_search, mock_create
    ):
        mock_token.return_value = ("access-token", None)
        mock_search.return_value = (None, None)
        mock_create.return_value = ("42", None)
        lead = self._lead(
            email="create@test.com",
            first_name="Create",
            display_name="Create Me",
        )

        ok, err = pipedrive_service.push_lead_to_pipedrive(self.integration, lead)

        self.assertTrue(ok)
        self.assertIsNone(err)
        mock_create.assert_called_once()
        lead.refresh_from_db()
        self.assertEqual(lead.matched_crm_id, "42")
        self.assertEqual(lead.event_channel, "pipedrive")
