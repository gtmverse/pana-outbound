"""Lead score nullable field tests."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadScoreNullableTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="lead-score-null@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Score WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.person = Person.objects.create(
            primary_email="score@example.com",
            full_name="Score Lead",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            source="manual",
            first_name="Score",
            last_name="Lead",
            display_name="Score Lead",
            email="score@example.com",
            lead_score=42,
            captured_by=self.user,
        )
        self.client.force_authenticate(user=self.user)

    def test_patch_can_clear_lead_score(self):
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/"
        resp = self.client.patch(url, {"lead_score": None}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.lead.refresh_from_db()
        self.assertIsNone(self.lead.lead_score)
