"""Tests for duplicate lead re-capture on manual create."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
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
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit 2026",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.person = Person.objects.create(
            primary_email="thanavdishithan@gridapps.ai",
            full_name="thanav gowtham",
        )
        self.existing = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            event=self.event,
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

    def test_recaptures_same_first_name_and_company_same_event(self):
        response = self.client.post(
            self.url,
            {
                "email": "thanavdishithan@gridapps.ai",
                "first_name": "Thanav",
                "last_name": "Gowtham",
                "company": "GRIDAPPS",
                "event": str(self.event.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data.get("recaptured"))
        self.assertEqual(response.data.get("existing_lead_id"), str(self.existing.id))
        self.assertEqual(Lead.objects.filter(event=self.event).count(), 1)

        self.existing.refresh_from_db()
        # Same identity in another casing keeps the stored spelling.
        self.assertEqual(self.existing.company, "Gridapps")
        self.assertEqual(self.existing.last_name, "gowtham")

        activities = LeadActivity.objects.filter(
            lead=self.existing,
            action="lead_recaptured",
        )
        self.assertEqual(activities.count(), 1)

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
                "event": str(self.event.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["duplicate"], "email")
        self.assertEqual(response.data["existing_lead_id"], str(self.existing.id))
        self.assertEqual(Lead.objects.filter(event=self.event).count(), 1)

        self.existing.refresh_from_db()
        self.assertEqual(self.existing.first_name, "thanav")
        self.assertEqual(self.existing.last_name, "gowtham")

    def test_recaptures_same_email_different_event_when_email_already_exists(self):
        """Same email at a new event updates the existing lead instead of duplicating."""
        other_event = Event.objects.create(
            workspace=self.workspace,
            name="Expo 2026",
            owner=self.user,
            start_date="2026-09-01",
            end_date="2026-09-02",
        )
        response = self.client.post(
            self.url,
            {
                "email": "thanavdishithan@gridapps.ai",
                "first_name": "thanav",
                "last_name": "Gowtham",
                "company": "Gridapps",
                "event": str(other_event.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data.get("recaptured"))
        self.assertEqual(Lead.objects.filter(person=self.person).count(), 1)
