"""Tests for CRM push destination tracking and activity logging."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.leads.models import Lead
from apps.leads.models.activity import LeadActivity
from apps.leads.services.crm_push_tracking import (
    get_crm_id_for_provider,
    lead_pushed_to_providers,
    log_crm_push_activity,
    record_crm_link,
)
from apps.leads.services.person_merge import get_or_create_person_by_email
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CrmPushTrackingTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="crm-track@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="CRM Track WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role="admin"
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name="Event",
        )
        person, _ = get_or_create_person_by_email(
            "track@test.com",
            defaults={"full_name": "Track"},
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=person,
            email="track@test.com",
            source="manual",
            captured_by=self.user,
        )

    def test_record_crm_link_preserves_source(self):
        record_crm_link(self.lead, "hubspot", "hs-100")
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.source, "manual")
        self.assertEqual(get_crm_id_for_provider(self.lead, "hubspot"), "hs-100")

    def test_multiple_crm_destinations(self):
        record_crm_link(self.lead, "hubspot", "hs-100")
        record_crm_link(self.lead, "pipedrive", "pd-200")
        self.lead.refresh_from_db()
        providers = lead_pushed_to_providers(self.lead)
        self.assertIn("hubspot", providers)
        self.assertIn("pipedrive", providers)

    def test_log_crm_push_activity(self):
        log_crm_push_activity(self.lead, "hubspot", user=self.user, crm_id="hs-1")
        act = LeadActivity.objects.filter(lead=self.lead, action="crm_pushed").first()
        self.assertIsNotNone(act)
        self.assertIn("HubSpot", act.details)
        self.assertEqual(act.changes.get("provider"), "hubspot")
