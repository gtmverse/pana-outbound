"""Bulk Enrich of selected leads: queued in the background, product-credit cost
per lead, progress + net credits via bulk-enrich/status/."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.leads.tasks import enrich_lead_async
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

RATES = {
    "lead_enrich": {"unit": "call", "multiplier": "3"},
    "lead_enrich_phone": {"unit": "call", "multiplier": "10"},
}


def make_lead(workspace, **fields):
    person = Person.objects.create(full_name=fields.get("first_name") or "x")
    return Lead.objects.create(workspace=workspace, person=person, **fields)


@override_settings(CREDIT_RATES=RATES, PRODUCT_CREDITS_PRIMARY=True)
class BulkEnrichApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email="bulk-admin@example.com", password="pw")
        self.viewer = User.objects.create_user(email="bulk-viewer@example.com", password="pw")
        self.workspace = Workspace.objects.create(name="Bulk Enrich WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.admin, role="admin", is_active=True
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.viewer, role="viewer", is_active=True
        )
        self.client = APIClient()
        self.url = f"/api/v1/{self.workspace.id}/leads/bulk-enrich/"

    def post(self, lead_ids, user=None):
        self.client.force_authenticate(user=user or self.admin)
        return self.client.post(self.url, {"lead_ids": lead_ids}, format="json")

    def test_queues_matchable_leads_and_skips_the_rest(self):
        by_name = make_lead(self.workspace, first_name="John", company="ABC")
        by_email = make_lead(self.workspace, email="jane@globex.com")
        no_keys = make_lead(self.workspace, first_name="Solo")
        other_ws = make_lead(Workspace.objects.create(name="Other"), email="x@y.com")

        with patch("apps.leads.tasks.schedule_lead_enrichment", return_value=2) as schedule:
            response = self.post(
                [str(by_name.id), str(by_email.id), str(no_keys.id), str(other_ws.id)]
            )

        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)
        queued = sorted(schedule.call_args.args[0])
        self.assertEqual(queued, sorted([str(by_name.id), str(by_email.id)]))
        self.assertEqual(response.data["queued_count"], 2)
        self.assertEqual(response.data["skipped_count"], 1)
        self.assertEqual(sorted(response.data["lead_ids"]), queued)
        self.assertTrue(response.data["started_at"])
        self.assertEqual(response.data["credits_per_lead"], "3")

    def test_phone_reveal_workspace_costs_the_phone_rate(self):
        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save()
        lead = make_lead(self.workspace, email="a@b.com")
        with patch("apps.leads.tasks.schedule_lead_enrichment", return_value=1):
            response = self.post([str(lead.id)])
        self.assertEqual(response.data["credits_per_lead"], "10")

    def test_get_returns_the_cost_per_lead(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["credits_per_lead"], "3")

    def test_empty_selection_is_rejected(self):
        self.assertEqual(self.post([]).status_code, status.HTTP_400_BAD_REQUEST)

    def test_viewer_cannot_bulk_enrich(self):
        lead = make_lead(self.workspace, email="a@b.com")
        response = self.post([str(lead.id)], user=self.viewer)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_status_endpoint_reports_progress(self):
        lead = make_lead(self.workspace, email="a@b.com")
        self.client.force_authenticate(user=self.admin)
        response = self.client.post(
            f"/api/v1/{self.workspace.id}/leads/bulk-enrich/status/",
            {"lead_ids": [str(lead.id)], "since": None},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["pending"], 1)
        self.assertEqual(response.data["credits_consumed"], "0")


class EnrichLeadAsyncTests(TestCase):
    def test_runs_full_enrich_and_records_the_result(self):
        workspace = Workspace.objects.create(name="Task WS")
        lead = make_lead(workspace, first_name="John", company="ABC")
        with patch(
            "apps.leads.services.enrichment.enrich_lead",
            return_value={"status": "completed", "email": "john@abc.com"},
        ) as enrich:
            result = enrich_lead_async(str(lead.id))
        self.assertIsNone(enrich.call_args.kwargs.get("focus"))
        self.assertEqual(result["status"], "completed")
        lead.refresh_from_db()
        self.assertEqual(lead.raw_payload["enrichment"]["status"], "completed")
        self.assertEqual(lead.raw_payload["enrichment"]["kind"], "bulk")
