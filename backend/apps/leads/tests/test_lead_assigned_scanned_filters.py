"""Tests for assigned_to, score and account lead list filters."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.leads.models import Lead, Person
from apps.outbound.models import Account
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadAssignedScannedFilterTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="lead-assigned-filter@test.com",
            password="secret123",
        )
        self.other = User.objects.create_user(
            email="lead-assigned-other@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Assigned Filter WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True, role="admin")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.other,
            is_active=True, role="admin")
        self.url = f"/api/v1/{self.workspace.id}/leads/"

        def make_lead(email, *, source="manual", assigned_to=None, captured_by=None, account=None):
            person = Person.objects.create(
                primary_email=email,
                full_name=email.split("@")[0],
            )
            return Lead.objects.create(
                workspace=self.workspace,
                person=person,
                first_name=email.split("@")[0],
                last_name="Test",
                email=email,
                source=source,
                captured_by=captured_by or self.user,
                assigned_to=assigned_to,
                account=account,
                lead_score=80 if email.startswith("hot") else 10,
            )

        self.account = Account.objects.create(workspace=self.workspace, name="Acme", domain="acme.io")
        self.my_lead = make_lead("mine@example.com", assigned_to=self.user, account=self.account)
        self.other_lead = make_lead("other@example.com", assigned_to=self.other, captured_by=self.other)
        self.unassigned_lead = make_lead("open@example.com", captured_by=self.other)
        self.apollo_lead = make_lead("apollo@example.com", source="apollo", captured_by=self.other)
        self.hot_unassigned = make_lead("hot@example.com")

        self.client.force_authenticate(user=self.user)

    def _emails(self, response):
        data = response.json()
        rows = data.get("results", data)
        return {row["email"] for row in rows}

    def test_assigned_to_filters_my_leads(self):
        response = self.client.get(
            self.url,
            {"assigned_to": "mine"},
        )
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("mine@example.com", emails)
        self.assertNotIn("other@example.com", emails)
        self.assertNotIn("open@example.com", emails)

    def test_assigned_to_mine_includes_captured_by(self):
        captured_only = Person.objects.create(
            primary_email="captured-only@example.com",
            full_name="Captured Only",
        )
        Lead.objects.create(
            workspace=self.workspace,
            person=captured_only,
            first_name="Captured",
            last_name="Only",
            email="captured-only@example.com",
            source="manual",
            captured_by=self.user,
            assigned_to=None,
        )
        response = self.client.get(self.url, {"assigned_to": "mine"})
        emails = self._emails(response)
        self.assertIn("captured-only@example.com", emails)

    def test_assigned_to_filters_by_user_id(self):
        response = self.client.get(
            self.url,
            {"assigned_to": str(self.user.id)},
        )
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("mine@example.com", emails)
        self.assertNotIn("other@example.com", emails)
        self.assertNotIn("open@example.com", emails)

    def test_assigned_to_unassigned(self):
        response = self.client.get(self.url, {"assigned_to": "unassigned"})
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("open@example.com", emails)
        self.assertIn("hot@example.com", emails)
        self.assertNotIn("mine@example.com", emails)
        self.assertNotIn("other@example.com", emails)

    def test_score_range_high(self):
        response = self.client.get(self.url, {"score_range": "high"})
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("hot@example.com", emails)
        self.assertNotIn("mine@example.com", emails)
        self.assertNotIn("open@example.com", emails)

    def test_account_id_param_filters(self):
        response = self.client.get(self.url, {"account_id": str(self.account.id)})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._emails(response), {"mine@example.com"})

    def test_account_condition_filter_is(self):
        response = self.client.get(self.url, {"flt": f"account|is|{self.account.id}"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._emails(response), {"mine@example.com"})

    def test_account_condition_filter_empty(self):
        response = self.client.get(self.url, {"flt": "account|empty|1"})
        self.assertEqual(response.status_code, 200)
        emails = self._emails(response)
        self.assertIn("open@example.com", emails)
        self.assertNotIn("mine@example.com", emails)

    def test_source_filter_apollo(self):
        response = self.client.get(self.url, {"source": "apollo"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._emails(response), {"apollo@example.com"})
