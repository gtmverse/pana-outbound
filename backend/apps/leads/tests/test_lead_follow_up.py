"""Tests for lead follow-up fields."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.lead_follow_up import (
    normalize_detailed_next_action,
    normalize_follow_up_reminder,
    normalize_next_action,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadFollowUpNormalizationTests(TestCase):
    def test_normalize_next_action(self):
        self.assertEqual(normalize_next_action("schedule_demo"), "schedule_demo")
        self.assertEqual(normalize_next_action("invalid"), "")

    def test_normalize_follow_up_reminder(self):
        self.assertEqual(normalize_follow_up_reminder("1_day_before"), "1_day_before")
        self.assertEqual(normalize_follow_up_reminder(""), "")

    def test_normalize_detailed_next_action_truncates(self):
        text = "x" * 400
        self.assertEqual(len(normalize_detailed_next_action(text)), 300)


class LeadFollowUpApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="followup@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Follow-up WS")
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

    def test_create_accepts_follow_up_fields(self):
        response = self.client.post(
            self.url,
            {
                "email": "follow@acme.com",
                "first_name": "Follow",
                "last_name": "Up",
                "company": "Acme",
                "event": str(self.event.id),
                "next_follow_up_date": "2026-05-22T09:00:00",
                "next_action": "schedule_demo",
                "detailed_next_action": "Schedule product demo with the solution team.",
                "notes": "Met at booth 4, interested in demo",
                "preferred_contact_method": "email",
                "follow_up_reminder": "1_day_before",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["next_action"], "schedule_demo")
        self.assertEqual(
            response.data["detailed_next_action"],
            "Schedule product demo with the solution team.",
        )
        self.assertEqual(response.data["follow_up_reminder"], "1_day_before")

        lead = Lead.objects.get(email="follow@acme.com")
        self.assertEqual(lead.next_action, "schedule_demo")
        self.assertEqual(lead.follow_up_reminder, "1_day_before")
        self.assertEqual(lead.notes, "Met at booth 4, interested in demo")

        # Verify IndividualFollowUp is automatically created and linked with only notes
        from apps.users.models import IndividualFollowUp

        fu = IndividualFollowUp.objects.filter(contact=lead, owner=self.user).first()
        self.assertIsNotNone(fu)
        self.assertEqual(fu.status, IndividualFollowUp.STATUS_TODO)
        self.assertEqual(fu.workspace, self.workspace)
        self.assertEqual(fu.next_follow_up_at, lead.next_follow_up_date)
        self.assertEqual(fu.notes, "Met at booth 4, interested in demo")

        # Verify it appears in the Follow-ups tab API endpoint
        fu_url = f"/api/v1/users/workspaces/{self.workspace.id}/follow-ups/"
        fu_response = self.client.get(fu_url)
        self.assertEqual(fu_response.status_code, status.HTTP_200_OK)
        self.assertEqual(fu_response.data["count"], 1)
        item = fu_response.data["results"][0]
        self.assertEqual(item["contact_id"], str(lead.id))
        self.assertEqual(item["contact_name"], "Follow Up")
        self.assertEqual(item["company"], "Acme")
        self.assertEqual(item["status"], "todo")
        self.assertEqual(item["next_action"], "schedule_demo")
        self.assertEqual(item["notes"], "Met at booth 4, interested in demo")

    def test_create_lead_without_follow_up_does_not_create_record(self):
        from apps.users.models import IndividualFollowUp

        response = self.client.post( 
            self.url,
            {
                "email": "nofollow@acme.com",
                "first_name": "No",
                "last_name": "Follow",
                "company": "Acme",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        lead = Lead.objects.get(email="nofollow@acme.com")
        self.assertFalse(IndividualFollowUp.objects.filter(contact=lead).exists())

    def test_recapture_lead_syncs_follow_up(self):
        from apps.users.models import IndividualFollowUp

        # Create initial lead
        self.client.post(
            self.url,
            {
                "email": "recapture@acme.com",
                "first_name": "First",
                "last_name": "Capture",
                "company": "Acme",
                "event": str(self.event.id),
            },
            format="json",
        )
        lead = Lead.objects.get(email="recapture@acme.com")
        self.assertFalse(IndividualFollowUp.objects.filter(contact=lead).exists())

        # Recapture with follow-up
        response = self.client.post(
            self.url,
            {
                "email": "recapture@acme.com",
                "first_name": "First",
                "last_name": "Capture",
                "company": "Acme",
                "event": str(self.event.id),
                "next_follow_up_date": "2026-06-15T11:00:00",
                "next_action": "call",
                "detailed_next_action": "Follow up call after keynote",
                "notes": "Met at afterparty",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        lead.refresh_from_db()
        self.assertEqual(lead.next_action, "call")

        fu = IndividualFollowUp.objects.filter(contact=lead, owner=self.user).first()
        self.assertIsNotNone(fu)
        self.assertEqual(fu.status, "todo")
        self.assertEqual(fu.next_follow_up_at, lead.next_follow_up_date)
        self.assertEqual(fu.notes, "Met at afterparty")
