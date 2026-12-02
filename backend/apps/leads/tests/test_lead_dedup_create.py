"""Tests for duplicate detection on manual lead create."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadDuplicateCreateTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="dedup-create@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Dedup Create WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.person = Person.objects.create(
            primary_email="thanavdishithan@gridapps.ai",
            full_name="thanav gowtham",
        )
        self.existing = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            email="thanavdishithan@gridapps.ai",
            first_name="thanav",
            last_name="gowtham",
            company="Gridapps",
            source="manual",
            captured_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    def test_same_first_name_and_company_returns_existing_lead(self):
        response = self.client.post(
            self.url,
            {
                "email": "thanavdishithan@gridapps.ai",
                "first_name": "Thanav",
                "last_name": "Gowtham",
                "company": "GRIDAPPS",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIs(response.data.get("duplicate"), True)
        self.assertEqual(response.data.get("id"), str(self.existing.id))
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)

        self.existing.refresh_from_db()
        # Same identity in another casing keeps the stored spelling.
        self.assertEqual(self.existing.company, "Gridapps")
        self.assertEqual(self.existing.last_name, "gowtham")

    def test_same_email_but_different_name_opens_the_existing_lead(self):
        """Second duplicate check: the email is already a lead's, so that lead
        is returned and nothing is created or changed."""
        response = self.client.post(
            self.url,
            {
                "email": "thanavdishithan@gridapps.ai",
                "first_name": "Different",
                "last_name": "Name",
                "company": "Gridapps",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["duplicate"], "email")
        self.assertEqual(response.data["existing_lead_id"], str(self.existing.id))
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)

        self.existing.refresh_from_db()
        self.assertEqual(self.existing.first_name, "thanav")
        self.assertEqual(self.existing.last_name, "gowtham")

    def test_same_identity_with_new_last_name_casing_is_not_duplicated(self):
        """Same name + company + email returns the existing lead instead of duplicating."""
        response = self.client.post(
            self.url,
            {
                "email": "thanavdishithan@gridapps.ai",
                "first_name": "thanav",
                "last_name": "Gowtham",
                "company": "Gridapps",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIs(response.data.get("duplicate"), True)
        self.assertEqual(Lead.objects.filter(person=self.person).count(), 1)
