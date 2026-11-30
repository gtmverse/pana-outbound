"""Hot Leads: marked hot or scoring 70+, and every new lead gets a score."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(CELERY_TASK_ALWAYS_EAGER=True)
class HotLeadsFilterTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="hot-filter@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Hot WS")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin", is_active=True)
        self.event = Event.objects.create(
            workspace=self.workspace, name="Hot Summit", owner=self.user, start_date="2026-06-01",
        )
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    def _lead(self, email, **extra):
        person = Person.objects.create(primary_email=email, full_name=email.split("@")[0])
        return Lead.objects.create(
            workspace=self.workspace, event=self.event, person=person,
            first_name=email.split("@")[0], email=email, source="manual", captured_by=self.user, **extra,
        )

    def _emails(self, **params):
        resp = self.client.get(self.url, params)
        self.assertEqual(resp.status_code, 200, resp.data)
        rows = resp.data.get("results", resp.data)
        return {r["email"] for r in rows}

    def test_hot_includes_marked_hot_and_scores_of_70_and_above(self):
        self._lead("seventy@example.com", lead_score=70)
        self._lead("ninety@example.com", lead_score=90)
        self._lead("marked@example.com", lead_score=20, event_interest_level="hot")
        self._lead("warm@example.com", lead_score=69, event_interest_level="warm")

        self.assertEqual(
            self._emails(score_range="hot"),
            {"seventy@example.com", "ninety@example.com", "marked@example.com"},
        )
        # "High (70+)" now really includes 70.
        self.assertEqual(self._emails(score_range="high"), {"seventy@example.com", "ninety@example.com"})
        self.assertEqual(self._emails(score_range="medium"), {"warm@example.com"})

    def test_a_lead_created_without_a_score_gets_one(self):
        from unittest import mock

        from apps.leads.tasks import score_new_lead

        # Run the queued task inline once the create commits.
        with mock.patch.object(score_new_lead, "delay", side_effect=lambda lead_id: score_new_lead(lead_id)):
            with self.captureOnCommitCallbacks(execute=True):
                lead = self._lead("unscored@example.com")

        lead.refresh_from_db()
        self.assertIsNotNone(lead.ai_lead_score)
        self.assertEqual(lead.lead_score, lead.ai_lead_score)

    def test_a_lead_created_with_a_score_keeps_it(self):
        lead = self._lead("manual-score@example.com", lead_score=88)

        lead.refresh_from_db()
        self.assertEqual(lead.lead_score, 88)
