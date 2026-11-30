"""Email enrichment from First Name + Company updates the same lead.

Apollo People Match takes first_name + organization_name without an email,
so an email-less lead can be enriched manually (POST /leads/<id>/enrich/) or
in the background after a CSV import (enrich_lead_email_async).
"""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models import Lead, Person
from apps.leads.services.lead_provisional import mark_lead_needs_email
from apps.leads.tasks import enrich_lead_email_async, schedule_missing_email_enrichment
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

FOUND = {
    "first_name": "Johnny",
    "last_name": "Smith",
    "name": "Johnny Smith",
    "title": "CTO",
    "email": "john.smith@abc.com",
    "organization": {"name": "ABC Technologies Pvt Ltd"},
}

MATCH = "apps.leads.services.enrichment.ApolloService.match_person_params"
ORG = "apps.leads.services.enrichment.ApolloService.enrich_organization"
SCORES = "apps.leads.services.lead_scoring.recompute_and_persist_lead_scores"


class EmailEnrichmentTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="enrich-email@test.com", password="pw")
        self.workspace = Workspace.objects.create(name="Enrich Email WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="admin", is_active=True,
        )
        self.person = Person.objects.create(full_name="John Smith")
        self.lead = Lead.objects.create(
            workspace=self.workspace, person=self.person, first_name="John",
            last_name="Smith", display_name="John Smith", company="ABC Technologies",
            job_title="Engineer", website="https://abc.com",
            linkedin_url="https://www.linkedin.com/in/johnsmith",
            email=None, source="csv", captured_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/enrich/"

    def enrich(self, payload=None):
        return self.client.post(self.url, payload or {}, format="json")

    @patch(SCORES)
    @patch(ORG, return_value=(None, 200))
    @patch(MATCH, return_value=(FOUND, 200))
    def test_email_less_lead_is_enriched_from_first_name_and_company(self, mock_match, *_):
        response = self.enrich()
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        kwargs = mock_match.call_args.kwargs
        self.assertNotIn("email", kwargs)
        self.assertEqual(kwargs["first_name"], "John")
        self.assertEqual(kwargs["organization_name"], "ABC Technologies")

    @patch(SCORES)
    @patch(ORG, return_value=(None, 200))
    @patch(MATCH, return_value=(FOUND, 200))
    def test_other_known_fields_are_sent(self, mock_match, *_):
        self.enrich()
        kwargs = mock_match.call_args.kwargs
        self.assertEqual(kwargs["last_name"], "Smith")
        self.assertEqual(kwargs["title"], "Engineer")
        self.assertEqual(kwargs["domain"], "abc.com")
        self.assertIn("johnsmith", kwargs["linkedin_url"])

    @patch(SCORES)
    @patch(ORG, return_value=(None, 200))
    @patch(MATCH, return_value=(FOUND, 200))
    def test_found_email_updates_the_same_lead_and_person(self, *_):
        response = self.enrich()
        self.assertEqual(response.data["lead_id"], str(self.lead.id))
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.email, "john.smith@abc.com")
        self.assertEqual(self.lead.person_id, self.person.id)
        self.person.refresh_from_db()
        self.assertEqual(self.person.primary_email, "john.smith@abc.com")
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)

    @patch(SCORES)
    @patch(ORG, return_value=(None, 200))
    @patch(MATCH, return_value=(FOUND, 200))
    def test_identity_fields_are_not_renamed(self, *_):
        self.enrich()
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.first_name, "John")
        self.assertEqual(self.lead.company, "ABC Technologies")

    @patch(SCORES)
    @patch(ORG, return_value=(None, 200))
    @patch(MATCH, return_value=(FOUND, 200))
    def test_email_owned_by_another_person_stays_on_the_lead(self, *_):
        other = Person.objects.create(full_name="Someone Else", primary_email="john.smith@abc.com")
        response = self.enrich()
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.email, "john.smith@abc.com")
        self.person.refresh_from_db()
        self.assertIsNone(self.person.primary_email)
        other.refresh_from_db()
        self.assertEqual(other.full_name, "Someone Else")

    @patch(SCORES)
    @patch(MATCH, return_value=(FOUND, 200))
    def test_provisional_lead_is_not_merged_into_a_lead_sharing_the_email(self, *_):
        other = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name="David", primary_email="john.smith@abc.com"),
            first_name="David", company="XYZ", email="john.smith@abc.com", source="manual",
        )
        mark_lead_needs_email(self.lead)
        response = self.enrich({"focus": "email"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(Lead.objects.filter(id=self.lead.id).exists())
        self.assertTrue(Lead.objects.filter(id=other.id).exists())
        self.lead.refresh_from_db()
        self.assertFalse((self.lead.raw_payload or {}).get("needs_email"))

    @patch(MATCH, return_value=(None, 404))
    def test_no_match_leaves_the_lead_in_place(self, _):
        response = self.enrich()
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.lead.refresh_from_db()
        self.assertIsNone(self.lead.email)
        self.assertEqual(self.lead.company, "ABC Technologies")

    @patch(SCORES)
    @patch(MATCH, return_value=(FOUND, 200))
    def test_background_task_fills_email(self, mock_match, _):
        result = enrich_lead_email_async(str(self.lead.id))
        self.assertEqual(result["status"], "completed")
        self.assertEqual(result["kind"], "email")
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.email, "john.smith@abc.com")
        self.assertEqual(self.lead.raw_payload["enrichment"]["kind"], "email")
        self.assertEqual(mock_match.call_args.kwargs["organization_name"], "ABC Technologies")
        # Email focus: imported fields are not replaced by Apollo's.
        self.assertEqual(self.lead.job_title, "Engineer")

    @patch(MATCH, side_effect=RuntimeError("apollo down"))
    def test_background_task_failure_keeps_the_lead(self, _):
        result = enrich_lead_email_async(str(self.lead.id))
        self.assertEqual(result["status"], "failed")
        self.lead.refresh_from_db()
        self.assertIsNone(self.lead.email)
        self.assertEqual(self.lead.raw_payload["enrichment"]["status"], "failed")

    @patch(MATCH)
    def test_background_task_skips_lead_that_already_has_email(self, mock_match):
        self.lead.email = "known@abc.com"
        self.lead.save(update_fields=["email"])
        result = enrich_lead_email_async(str(self.lead.id))
        self.assertEqual(result["reason"], "already_has_email")
        mock_match.assert_not_called()

    def test_schedule_queues_after_commit(self):
        with patch("apps.leads.tasks.enrich_lead_email_async.apply_async") as apply_async:
            with self.captureOnCommitCallbacks(execute=True):
                queued = schedule_missing_email_enrichment([self.lead.id])
        self.assertEqual(queued, 1)
        apply_async.assert_called_once()
        self.assertEqual(apply_async.call_args.kwargs["args"], [str(self.lead.id)])
