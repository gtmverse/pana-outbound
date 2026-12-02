"""Tests for Pana lifecycle and event-lead attribution."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.leads.lifecycle_choices import (
    PANA_LIFECYCLE_CONTACT,
    PANA_LIFECYCLE_CUSTOMER,
    PANA_LIFECYCLE_DEMO_BOOKED,
    PANA_LIFECYCLE_LEAD,
)
from apps.leads.models import Lead, Person
from apps.leads.services.attribution import (
    apply_attribution_and_save,
    apply_first_touch_on_create,
    apply_latest_touch,
    is_engagement_source,
)
from apps.leads.services.lifecycle import (
    apply_closed_won_from_crm,
    promote_demo_booked,
    promote_from_lead,
    promote_pana_lifecycle,
    sync_crm_lifecycle_stage,
)
from apps.workspaces.models import Workspace

User = get_user_model()


class LifecycleAndAttributionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="lifecycle@test.com",
            password="pass",
        )
        self.workspace = Workspace.objects.create(name="Lifecycle WS")
        self.person = Person.objects.create(
            primary_email="jane@example.com",
            full_name="Jane Doe",
        )

    def _make_lead(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "person": self.person,
            "source": "manual",
            "captured_by": self.user,
            "first_name": "Jane",
            "last_name": "Doe",
            "display_name": "Jane Doe",
            "email": "jane@example.com",
            "company": "Acme",
            "status": "qualified",
        }
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    def test_manual_entry_promotes_to_lead_and_sets_first_touch(self):
        lead = self._make_lead(source="manual")
        apply_attribution_and_save(lead, created=True)
        contact = promote_from_lead(lead)

        lead.refresh_from_db()
        self.assertEqual(lead.event_lead_source, "manual_entry")
        self.assertEqual(lead.first_capture_method, "manual_entry")
        self.assertIsNotNone(lead.first_touch_at)
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_LEAD)
        self.assertEqual(contact.contact_origin, "manual")

    def test_apollo_prospect_stays_contact_until_engaged(self):
        lead = self._make_lead(source="apollo")
        apply_attribution_and_save(lead, created=True)
        contact = promote_from_lead(lead, source="outbound")
        lead.refresh_from_db()
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_CONTACT)
        self.assertEqual(lead.event_lead_source, "prospecting")
        self.assertEqual(lead.first_capture_method, "apollo")
        self.assertEqual(lead.first_source_channel, "outbound")

    def test_event_lead_source_immutable_on_later_touches(self):
        lead = self._make_lead(source="manual")
        apply_first_touch_on_create(lead)
        lead.save()
        original = lead.event_lead_source

        # Simulate later CSV touch attempting to rewrite first-touch
        lead.source = "csv"
        apply_first_touch_on_create(lead)
        lead.save()
        lead.refresh_from_db()
        self.assertEqual(lead.event_lead_source, original)

    def test_crm_sync_stays_contact(self):
        lead = self._make_lead(source="hubspot", event_name="")
        apply_attribution_and_save(lead, created=True)
        contact = promote_from_lead(lead)
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_CONTACT)
        self.assertEqual(contact.contact_origin, "hubspot")
        self.assertEqual(lead.event_lead_source, "existing_crm_contact")

    def test_automation_forward_only_manual_can_downgrade(self):
        lead = self._make_lead()
        contact = promote_from_lead(lead)
        promote_demo_booked(contact)
        contact.refresh_from_db()
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_DEMO_BOOKED)

        # Automation cannot demote
        promote_pana_lifecycle(contact, PANA_LIFECYCLE_LEAD, source="system")
        contact.refresh_from_db()
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_DEMO_BOOKED)

        # Manual can demote
        promote_pana_lifecycle(
            contact, PANA_LIFECYCLE_LEAD, source="manual", allow_downgrade=True
        )
        contact.refresh_from_db()
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_LEAD)

    def test_crm_lifecycle_mirror_does_not_change_pana(self):
        lead = self._make_lead()
        contact = promote_from_lead(lead)
        sync_crm_lifecycle_stage(contact, "opportunity")
        contact.refresh_from_db()
        self.assertEqual(contact.crm_lifecycle_stage, "opportunity")
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_LEAD)

    def test_closed_won_promotes_customer_and_fill_when_empty(self):
        lead = self._make_lead()
        contact = promote_from_lead(lead)
        apply_closed_won_from_crm(contact, closed_revenue=12000)
        contact.refresh_from_db()
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_CUSTOMER)
        self.assertEqual(float(contact.closed_revenue), 12000.0)

        apply_closed_won_from_crm(contact, closed_revenue=99000)
        contact.refresh_from_db()
        self.assertEqual(float(contact.closed_revenue), 12000.0)

    def test_lead_patch_can_set_lifecycle_manually(self):
        from rest_framework.test import APIClient

        from apps.workspaces.models import WorkspaceMembership

        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        lead = self._make_lead()
        promote_from_lead(lead)
        client = APIClient()
        client.force_authenticate(user=self.user)
        url = f"/api/v1/{self.workspace.id}/leads/{lead.id}/"
        response = client.patch(
            url,
            {"pana_lifecycle_stage": PANA_LIFECYCLE_DEMO_BOOKED},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data["contact"]["pana_lifecycle_stage"],
            PANA_LIFECYCLE_DEMO_BOOKED,
        )
        # Manual downgrade also allowed
        response = client.patch(
            url,
            {"pana_lifecycle_stage": PANA_LIFECYCLE_CONTACT},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data["contact"]["pana_lifecycle_stage"],
            PANA_LIFECYCLE_CONTACT,
        )

    def test_system_sources_are_not_engagement(self):
        self.assertFalse(is_engagement_source("hubspot"))
        self.assertFalse(is_engagement_source("csv"))
        self.assertTrue(is_engagement_source("ocr"))
        self.assertTrue(is_engagement_source("form"))

    def test_latest_touch_updates_without_changing_first(self):
        lead = self._make_lead(source="form")
        apply_attribution_and_save(lead, created=True)
        first_source = lead.event_lead_source
        first_method = lead.first_capture_method

        apply_latest_touch(
            lead,
            event_source="badge_scan",
            capture_method="badge_scan",
            activity_source="Booth QR",
            source_channel="event",
        )
        lead.save()
        lead.refresh_from_db()
        self.assertEqual(lead.event_lead_source, first_source)
        self.assertEqual(lead.first_capture_method, first_method)
        self.assertEqual(lead.latest_event_source, "badge_scan")
        self.assertEqual(lead.latest_activity_source, "Booth QR")
