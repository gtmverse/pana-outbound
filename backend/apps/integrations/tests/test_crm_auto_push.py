"""Per-CRM "push captured leads" checkbox: which CRMs a saved lead goes to."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.crm_auto_push import AUTO_PUSH_CONFIG_KEY
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

HUBSPOT_PUSH = "apps.integrations.services.hubspot_service.push_lead_to_hubspot"
PIPEDRIVE_PUSH = "apps.integrations.services.pipedrive_service.push_lead_to_pipedrive"
ZOHO_PUSH = "apps.integrations.services.zohocrmservice.push_lead_to_zoho"
SALESFORCE_PUSH = "apps.integrations.services.salesforce_service.push_lead_to_salesforce"
ATTIO_PUSH = "apps.integrations.services.attio_service.push_lead_to_attio"
DYNAMICS_PUSH = "apps.integrations.services.microsoft_dynamics_365_service.push_lead_to_dynamics"

ALL_PROVIDERS = (
    "hubspot",
    "pipedrive",
    "salesforce",
    "zoho-crm",
    "attio",
    "microsoft-dynamics-365",
)


class _AutoPushBase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="auto-push@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Auto push WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role="admin"
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.connections = {}

    def connect(self, provider_key, auto_push=None):
        config = {}
        if auto_push is not None:
            config[AUTO_PUSH_CONFIG_KEY] = auto_push
        connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key=provider_key,
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={"access_token": "token", "refresh_token": "refresh"},
            config=config,
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        self.connections[provider_key] = connection
        return connection

    def make_lead(self, email="captured@example.com", **kwargs):
        person = Person.objects.create(primary_email=email, full_name="Captured Lead")
        defaults = dict(
            workspace=self.workspace,
            workspace_assignment_source="explicit",
            event=self.event,
            person=person,
            source="form",
            first_name="Captured",
            last_name="Lead",
            display_name="Captured Lead",
            email=email,
            captured_by=self.user,
        )
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)


@patch(DYNAMICS_PUSH, return_value=(True, None))
@patch(ATTIO_PUSH, return_value=(True, None))
@patch(SALESFORCE_PUSH, return_value=(True, None))
@patch(ZOHO_PUSH, return_value=(True, None))
@patch(PIPEDRIVE_PUSH, return_value=(True, None))
@patch(HUBSPOT_PUSH, return_value=(True, None))
class CrmAutoPushSignalTests(_AutoPushBase):
    def _called(self, *mocks):
        names = ("hubspot", "pipedrive", "zoho-crm", "salesforce", "attio", "microsoft-dynamics-365")
        return {name for name, mock in zip(names, mocks) if mock.called}

    def test_only_checked_crms_receive_captured_lead(self, *mocks):
        for provider in ALL_PROVIDERS:
            self.connect(provider, auto_push=provider in ("hubspot", "zoho-crm"))

        self.make_lead()

        self.assertEqual(self._called(*mocks), {"hubspot", "zoho-crm"})

    def test_every_checked_crm_receives_lead(self, *mocks):
        for provider in ALL_PROVIDERS:
            self.connect(provider, auto_push=True)

        self.make_lead()

        self.assertEqual(self._called(*mocks), set(ALL_PROVIDERS))

    def test_unchecked_hubspot_gets_nothing(self, *mocks):
        self.connect("hubspot", auto_push=False)

        self.make_lead()

        self.assertEqual(self._called(*mocks), set())

    def test_default_keeps_hubspot_and_pipedrive_on_others_off(self, *mocks):
        for provider in ALL_PROVIDERS:
            self.connect(provider)

        self.make_lead()

        self.assertEqual(self._called(*mocks), {"hubspot", "pipedrive"})

    def test_lead_imported_from_one_crm_is_not_copied_to_others(self, *mocks):
        self.connect("hubspot", auto_push=True)
        self.connect("zoho-crm", auto_push=True)

        self.make_lead(source="hubspot", event_channel="hubspot", matched_crm_id="hs-1")

        self.assertEqual(self._called(*mocks), {"hubspot"})

    def test_crm_lead_keeps_two_way_sync_with_its_own_crm_when_unchecked(self, *mocks):
        self.connect("zoho-crm", auto_push=False)

        self.make_lead(source="zoho-crm", event_channel="zoho-crm", matched_crm_id="z-1")

        self.assertEqual(self._called(*mocks), {"zoho-crm"})

    def test_attio_import_is_not_pushed_back_to_attio(self, *mocks):
        self.connect("attio", auto_push=True)

        self.make_lead(source="attio", event_channel="attio", matched_crm_id="a-1")

        self.assertEqual(self._called(*mocks), set())

    def test_unrelated_field_update_does_not_push(self, *mocks):
        self.connect("hubspot", auto_push=True)
        lead = self.make_lead()
        mocks[0].reset_mock()

        lead.lead_score = 50
        lead.save(update_fields=["lead_score"])

        mocks[0].assert_not_called()

    def test_disconnected_crm_gets_nothing(self, *mocks):
        connection = self.connect("hubspot", auto_push=True)
        connection.status = ConnectionStatus.DISCONNECTED
        connection.save()

        self.make_lead()

        self.assertEqual(self._called(*mocks), set())


class CrmAutoPushApiTests(_AutoPushBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _url(self, connection):
        return f"/api/v1/integrations/connections/{connection.id}/"

    def test_patch_sets_checkbox(self):
        connection = self.connect("zoho-crm")

        response = self.client.patch(self._url(connection), {"auto_push_leads": True}, format="json")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json()["auto_push_leads"])
        connection.refresh_from_db()
        self.assertIs(connection.config[AUTO_PUSH_CONFIG_KEY], True)

    def test_patch_unticks_hubspot(self):
        connection = self.connect("hubspot")

        response = self.client.patch(self._url(connection), {"auto_push_leads": False}, format="json")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(response.json()["auto_push_leads"])

    def test_patch_rejects_non_boolean(self):
        connection = self.connect("hubspot")

        response = self.client.patch(self._url(connection), {"auto_push_leads": "yes"}, format="json")

        self.assertEqual(response.status_code, 400)

    def test_patch_rejects_non_crm_provider(self):
        connection = self.connect("slack")

        response = self.client.patch(self._url(connection), {"auto_push_leads": True}, format="json")

        self.assertEqual(response.status_code, 400)

    def test_patch_requires_admin(self):
        connection = self.connect("hubspot")
        member = User.objects.create_user(email="member@test.com", password="secret123")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=member, is_active=True, role="viewer"
        )
        self.client.force_authenticate(member)

        response = self.client.patch(self._url(connection), {"auto_push_leads": False}, format="json")

        self.assertEqual(response.status_code, 403)

    def test_connection_list_reports_effective_choice(self):
        self.connect("hubspot")
        self.connect("zoho-crm")
        self.connect("slack")

        response = self.client.get(f"/api/v1/{self.workspace.id}/integrations/connections/")

        self.assertEqual(response.status_code, 200, response.content)
        by_key = {row["provider_key"]: row["auto_push_leads"] for row in response.json()["results"]}
        self.assertEqual(by_key, {"hubspot": True, "zoho-crm": False, "slack": None})
