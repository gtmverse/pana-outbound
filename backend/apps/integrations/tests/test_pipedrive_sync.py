"""Tests for Pipedrive person → lead sync."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.integrations.services.pipedrive_service import (
    _person_company,
    sync_persons,
)
from apps.leads.models import Lead
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

PIPEDRIVE_PERSON_NO_ORG = {
    "id": 42,
    "name": "testing",
    "email": [{"value": "testing@default.com", "primary": True}],
    "phone": [{"value": "232232323", "primary": True}],
    "org_id": None,
}

PIPEDRIVE_PERSON_EMPTY_ORG = {
    "id": 43,
    "name": "No Org Name",
    "email": [{"value": "noorg@example.com", "primary": True}],
    "org_id": {"value": 99, "name": None},
}


class PipedrivePersonCompanyTests(TestCase):
    def test_person_company_returns_empty_string_when_org_missing(self):
        self.assertEqual(_person_company(PIPEDRIVE_PERSON_NO_ORG), "")
        self.assertEqual(_person_company(PIPEDRIVE_PERSON_EMPTY_ORG), "")

    def test_person_company_returns_org_name(self):
        person = {
            "org_id": {"value": 1, "name": "Acme Corp"},
        }
        self.assertEqual(_person_company(person), "Acme Corp")


class PipedriveSyncPersonsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="pipedrive-sync@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Pipedrive Sync WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role="admin",
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Demo Event",
            owner=self.user,
            start_date="2026-08-01",
        )
        self.integration = MagicMock()

    def _sync(self, persons):
        with patch(
            "apps.integrations.services.credential_resolver.resolve_pipedrive_auth",
            return_value=self.integration,
        ), patch(
            "apps.integrations.services.pipedrive_service.get_valid_access_token",
            return_value=("token", None),
        ), patch(
            "apps.integrations.services.pipedrive_service.fetch_persons_page",
            return_value=(persons, False),
        ):
            return sync_persons(self.workspace, self.event, self.user)

    def test_sync_creates_lead_when_person_has_no_org(self):
        result = self._sync([PIPEDRIVE_PERSON_NO_ORG])

        self.assertEqual(result["created"], 1)
        lead = Lead.objects.get(
            workspace=self.workspace,
            matched_crm_id="42",
        )
        self.assertEqual(lead.first_name, "testing")
        self.assertEqual(lead.email, "testing@default.com")
        self.assertEqual(lead.company, "")

    def test_sync_creates_lead_when_org_name_is_null(self):
        result = self._sync([PIPEDRIVE_PERSON_EMPTY_ORG])

        self.assertEqual(result["created"], 1)
        lead = Lead.objects.get(
            workspace=self.workspace,
            matched_crm_id="43",
        )
        self.assertEqual(lead.company, "")
