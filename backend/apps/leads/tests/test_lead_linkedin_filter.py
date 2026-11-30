"""Tests for the has_linkedin condition filter on the leads list."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadLinkedinFilterTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="lead-linkedin-filter@test.com", password="secret123"
        )
        self.workspace = Workspace.objects.create(name="LinkedIn Filter WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="admin", is_active=True
        )
        self.url = f"/api/v1/{self.workspace.id}/leads/"

        def make_lead(email, linkedin_url=""):
            person = Person.objects.create(primary_email=email, full_name=email)
            return Lead.objects.create(
                workspace=self.workspace,
                person=person,
                first_name=email.split("@")[0],
                email=email,
                source="manual",
                captured_by=self.user,
                linkedin_url=linkedin_url,
            )

        make_lead("with@example.com", "https://www.linkedin.com/in/with")
        make_lead("without@example.com")
        self.client.force_authenticate(user=self.user)

    def _emails(self, response):
        data = response.json()
        rows = data.get("results", data)
        return {row["email"] for row in rows}

    def test_has_linkedin_true(self):
        response = self.client.get(self.url, {"flt": "has_linkedin|is|true"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._emails(response), {"with@example.com"})

    def test_has_linkedin_false(self):
        response = self.client.get(self.url, {"flt": "has_linkedin|is|false"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._emails(response), {"without@example.com"})
