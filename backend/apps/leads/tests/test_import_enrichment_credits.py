"""CSV import "Find missing emails": product-credit cost up front and the net
credits the background lookups consumed from the workspace balance."""

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone

from apps.billing.models import CreditLedgerEntry
from apps.leads.models import Lead, Person
from apps.leads.services.csv_import import build_preview_payload, run_bulk_lead_import
from apps.leads.services.import_enrichment import import_enrichment_status
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

MAPPING = {"First Name": "first_name", "Company": "company", "Email": "email"}
RATES = {
    "lead_enrich": {"unit": "call", "multiplier": "3"},
    "lead_enrich_phone": {"unit": "call", "multiplier": "10"},
}


def make_lead(workspace, first_name, company="ABC"):
    person = Person.objects.create(full_name=first_name)
    return Lead.objects.create(
        workspace=workspace, person=person, first_name=first_name, company=company
    )


def ledger(workspace, lead, credits, *, direction="debit", key, at=None):
    entry = CreditLedgerEntry.objects.create(
        workspace=workspace,
        direction=direction,
        source="lead_enrich",
        feature="lead_enrich",
        credits=Decimal(credits),
        idempotency_key=key,
        reference_type="lead",
        reference_id=str(lead.id),
    )
    if at is not None:
        CreditLedgerEntry.objects.filter(pk=entry.pk).update(created_at=at)
    return entry


def mark_enriched(lead, status, *, email="", at=None, reason=None):
    lead.email = email
    payload = dict(lead.raw_payload or {})
    payload["enrichment"] = {
        "status": status,
        "at": (at or timezone.now()).isoformat(),
        **({"reason": reason} if reason else {}),
    }
    lead.raw_payload = payload
    lead.save()


@override_settings(CREDIT_RATES=RATES, PRODUCT_CREDITS_PRIMARY=True)
class ImportEnrichmentCreditsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="csv-credits@example.com", password="pw")
        self.workspace = Workspace.objects.create(name="CSV Credits WS")
        WorkspaceMembership.objects.create(user=self.user, workspace=self.workspace, role="owner")

    def run_import(self, rows, **kwargs):
        return run_bulk_lead_import(
            rows, MAPPING, event=None, user=self.user,
            workspace_id=self.workspace.id, **kwargs,
        )

    def test_preview_reports_cost_per_lookup_and_empty_cells(self):
        rows = [
            {"First Name": "John", "Company": "ABC", "Email": ""},
            {"First Name": "Jane", "Company": "Globex", "Email": "jane@globex.com"},
            {"First Name": "Dev", "Company": "XYZ", "Email": "  "},
        ]
        payload = build_preview_payload(rows, list(rows[0]), self.workspace.id)
        self.assertEqual(payload["enrichment_credits_per_lead"], "3")
        self.assertEqual(payload["empty_counts"]["Email"], 2)
        self.assertEqual(payload["empty_counts"]["First Name"], 0)

    @override_settings(PRODUCT_CREDITS_PRIMARY=False)
    def test_no_product_cost_when_product_credits_are_off(self):
        payload = build_preview_payload([{"Email": ""}], ["Email"], self.workspace.id)
        self.assertEqual(payload["enrichment_credits_per_lead"], "0")

    def test_import_returns_the_queued_leads_and_start_time(self):
        with patch("apps.leads.tasks.schedule_missing_email_enrichment", return_value=1):
            result = self.run_import(
                [
                    {"First Name": "John", "Company": "ABC", "Email": ""},
                    {"First Name": "Jane", "Company": "Globex", "Email": "jane@globex.com"},
                ],
                enrich_missing_emails=True,
            )
        john = Lead.objects.get(workspace=self.workspace, first_name="John")
        self.assertEqual(result["enrichment_lead_ids"], [str(john.id)])
        self.assertTrue(result["enrichment_started_at"])
        self.assertEqual(result["enrichment_credits_per_lead"], "3")

    def test_import_without_lookups_has_no_start_time(self):
        result = self.run_import([{"First Name": "John", "Company": "ABC", "Email": ""}])
        self.assertEqual(result["enrichment_lead_ids"], [])
        self.assertIsNone(result["enrichment_started_at"])

    def test_status_counts_progress_and_net_credits_since_the_import(self):
        leads = [
            make_lead(self.workspace, name)
            for name in ("Found", "Missing", "Pending", "NoCredits")
        ]
        found, missing, pending, no_credits = leads
        started = timezone.now()
        before = started - timedelta(days=1)

        mark_enriched(found, "completed", email="found@abc.com")
        mark_enriched(missing, "completed")
        mark_enriched(pending, "completed", at=before)  # earlier run: still pending
        mark_enriched(no_credits, "failed", reason="insufficient_credits")

        ledger(self.workspace, found, "3", key="a")
        ledger(self.workspace, missing, "3", key="b")
        ledger(self.workspace, missing, "1", direction="credit", key="refund")
        ledger(self.workspace, pending, "3", key="old", at=before)
        other = make_lead(self.workspace, "Other", "X")
        ledger(self.workspace, other, "3", key="other")  # not in this import

        status = import_enrichment_status(
            self.workspace.id, [str(lead.id) for lead in leads], started.isoformat()
        )
        self.assertEqual(status["total"], 4)
        self.assertEqual(status["completed"], 3)
        self.assertEqual(status["pending"], 1)
        self.assertEqual(status["found"], 1)
        self.assertEqual(status["not_found"], 1)
        self.assertEqual(status["failed"], 1)
        self.assertEqual(status["insufficient_credits"], 1)
        self.assertEqual(status["credits_consumed"], "5")
        self.assertEqual(status["credits_per_lead"], "3")

    def test_status_ignores_leads_from_another_workspace(self):
        other_ws = Workspace.objects.create(name="Other WS")
        lead = make_lead(other_ws, "X", "Y")
        mark_enriched(lead, "completed", email="x@y.com")
        ledger(other_ws, lead, "3", key="x")
        status = import_enrichment_status(self.workspace.id, [str(lead.id)], None)
        self.assertEqual(status["completed"], 0)
        self.assertEqual(status["credits_consumed"], "0")
