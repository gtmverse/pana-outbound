"""Tests for lead qualification field normalization and API."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.lead_qualification import (
    apply_decision_role_attrs,
    coerce_incoming_choice_fields,
    normalize_interested_in,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadQualificationNormalizationTests(TestCase):
    def test_normalize_interested_in_from_string(self):
        self.assertEqual(normalize_interested_in("product_demo"), ["product_demo"])

    def test_normalize_interested_in_from_list(self):
        self.assertEqual(
            normalize_interested_in(["pricing", "product_demo", "pricing"]),
            ["pricing", "product_demo"],
        )

    def test_apply_decision_role_syncs_boolean(self):
        attrs = {"decision_role": "influencer"}
        apply_decision_role_attrs(attrs)
        self.assertEqual(attrs["decision_role"], "influencer")
        self.assertFalse(attrs["decision_maker"])

        attrs = {"decision_maker": True}
        apply_decision_role_attrs(attrs)
        self.assertEqual(attrs["decision_role"], "decision_maker")
        self.assertTrue(attrs["decision_maker"])

    def test_coerce_incoming_choice_fields_empty_strings(self):
        data = coerce_incoming_choice_fields(
            {"company_size": "", "customer_type": "", "event_interest_level": ""}
        )
        self.assertIsNone(data["company_size"])
        self.assertIsNone(data["customer_type"])
        self.assertIsNone(data["event_interest_level"])

    def test_coerce_incoming_choice_fields_legacy_interest(self):
        data = coerce_incoming_choice_fields({"event_interest_level": "high"})
        self.assertEqual(data["event_interest_level"], "hot")


class LeadQualificationApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="qualification@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Qualification WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    def test_create_accepts_multi_interested_in_and_decision_role(self):
        response = self.client.post(
            self.url,
            {
                "email": "buyer@acme.com",
                "first_name": "Buyer",
                "last_name": "Lead",
                "company": "Acme",
                "event": str(self.event.id),
                "event_interest_level": "hot",
                "interested_in": ["product_demo", "pricing"],
                "decision_role": "decision_maker",
                "purchase_timeline": "0_30_days",
                "deal_budget_range": "50k_100k",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(
            response.data["interested_in"],
            ["product_demo", "pricing"],
        )
        self.assertEqual(response.data["decision_role"], "decision_maker")
        self.assertTrue(response.data["decision_maker"])

        lead = Lead.objects.get(email="buyer@acme.com")
        self.assertEqual(lead.interested_in, ["product_demo", "pricing"])
        self.assertEqual(lead.decision_role, "decision_maker")

    def test_patch_accepts_legacy_single_interested_in_string(self):
        person = Person.objects.create(
            primary_email="legacy@example.com",
            full_name="Legacy Lead",
        )
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email="legacy@example.com",
            first_name="Legacy",
            last_name="Lead",
            source="manual",
        )
        detail_url = f"/api/v1/{self.workspace.id}/leads/{lead.id}/"
        response = self.client.patch(
            detail_url,
            {"interested_in": "partnership"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["interested_in"], ["partnership"])

    def test_create_accepts_empty_mobile_choice_fields(self):
        """Mobile clients often send \"\" for unset dropdowns."""
        response = self.client.post(
            self.url,
            {
                "email": "mobile@acme.com",
                "first_name": "Mobile",
                "last_name": "User",
                "company": "Acme",
                "event": str(self.event.id),
                "source": "manual",
                "company_size": "",
                "customer_type": "",
                "event_interest_level": "",
                "purchase_timeline": "",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        lead = Lead.objects.get(email="mobile@acme.com")
        self.assertIsNone(lead.company_size)
        self.assertIsNone(lead.customer_type)
        self.assertIsNone(lead.event_interest_level)

    def test_create_maps_legacy_event_interest_level(self):
        response = self.client.post(
            self.url,
            {
                "email": "legacy-interest@acme.com",
                "first_name": "Legacy",
                "last_name": "Interest",
                "company": "Acme",
                "event": str(self.event.id),
                "source": "manual",
                "event_interest_level": "medium",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["event_interest_level"], "warm")
