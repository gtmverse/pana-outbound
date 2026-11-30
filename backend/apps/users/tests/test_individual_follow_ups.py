from datetime import datetime

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.leads.models import Lead
from apps.leads.models.person import Person
from apps.users.models import IndividualFollowUp
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


@override_settings(RATELIMIT_ENABLE=False)
class IndividualFollowUpApiTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(email="follow-owner@example.com", password="password")
        self.other = User.objects.create_user(email="follow-other@example.com", password="password")
        self.workspace = Workspace.objects.create(name="Follow WS", owner=self.owner)
        WorkspaceMembership.objects.create(
            user=self.owner, workspace=self.workspace, role="owner", is_active=True
        )
        WorkspaceMembership.objects.create(
            user=self.other, workspace=self.workspace, role="member", is_active=True
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.owner)
        self.other_client = APIClient()
        self.other_client.force_authenticate(user=self.other)
        self.url = f"/api/v1/users/workspaces/{self.workspace.id}/follow-ups/"
        self.contact = self._contact("Sarah Chen", "CloudWave", "SaaStr 2026", ["hot"])

    def _contact(self, name, company, event_name, tags):
        person = Person.objects.create(full_name=name, primary_email=f"{name.split()[0].lower()}@example.com")
        first, _, last = name.partition(" ")
        return Lead.objects.create(
            workspace=self.workspace,
            person=person,
            source="manual",
            first_name=first,
            last_name=last,
            display_name=name,
            email=person.primary_email,
            company=company,
            job_title="VP",
            event_name=event_name,
            tags=tags,
            captured_by=self.owner,
        )

    def _payload(self, **overrides):
        body = {
            "contact_id": str(self.contact.id),
            "next_follow_up_at": "2026-09-24T09:00:00Z",
            "status": "todo",
            "notes": "Send the deck",
        }
        body.update(overrides)
        return body

    def test_owner_create_then_same_contact_updates(self):
        created = self.client.post(self.url, self._payload(), format="json")
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data["contact_name"], "Sarah Chen")
        self.assertEqual(created.data["company"], "CloudWave")
        self.assertEqual(created.data["event_name"], "SaaStr 2026")
        self.assertEqual(created.data["status"], "todo")
        self.assertEqual(created.data["tags"], ["hot"])

        again = self.client.post(
            self.url,
            self._payload(status="in_progress", notes="Booked Thursday"),
            format="json",
        )
        self.assertEqual(again.status_code, 200, again.data)
        self.assertEqual(again.data["id"], created.data["id"])
        self.assertEqual(again.data["status"], "in_progress")
        self.assertEqual(IndividualFollowUp.objects.filter(owner=self.owner).count(), 1)

        listed = self.client.get(self.url, {"timezone": "UTC"})
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["count"], 1)

    def test_another_member_cannot_read(self):
        created = self.client.post(self.url, self._payload(), format="json")
        follow_id = created.data["id"]

        listed = self.other_client.get(self.url)
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["results"], [])

        hidden = self.other_client.get(f"{self.url}{follow_id}/")
        self.assertEqual(hidden.status_code, 404)
        self.assertTrue(IndividualFollowUp.objects.filter(pk=follow_id, owner=self.owner).exists())

    def test_buckets_and_summary(self):
        frozen = timezone.make_aware(datetime(2026, 9, 24, 12, 0))
        contacts = [
            (self.contact, "2026-09-24T09:00:00Z", "in_progress"),
            (self._contact("David Miller", "NexaTech", "SaaStr 2026", ["warm"]), "2026-09-26T09:00:00Z", "todo"),
            (self._contact("Jessica Patel", "Growthly", "HLTH USA", []), "2026-10-05T09:00:00Z", "in_progress"),
            (self._contact("Priya Sharma", "Elevate", "ProductCon", []), "2026-09-01T09:00:00Z", "completed"),
            (self._contact("James Wilson", "InfraScale", "AWS re:Invent", []), "2026-09-24T15:00:00Z", "in_progress"),
            (self._contact("Emily Davis", "Amazon", "AWS re:Invent", []), "2026-09-20T09:00:00Z", "cancelled"),
        ]
        for contact, when, status in contacts:
            response = self.client.post(
                self.url,
                {"contact_id": str(contact.id), "next_follow_up_at": when, "status": status},
                format="json",
            )
            self.assertIn(response.status_code, (200, 201), response.data)

        with patch_now(frozen):
            summary = self.client.get(f"{self.url}summary/", {"timezone": "UTC", "month": "2026-09"})
            due = self.client.get(self.url, {"timezone": "UTC", "bucket": "due_now"})
            upcoming = self.client.get(self.url, {"timezone": "UTC", "bucket": "upcoming"})

        self.assertEqual(summary.status_code, 200, summary.data)
        self.assertEqual(summary.data["all"], 6)
        self.assertEqual(summary.data["due_now"], 2)
        self.assertEqual(summary.data["this_week"], 3)
        self.assertEqual(summary.data["upcoming"], 1)
        self.assertEqual(summary.data["completed"], 1)
        self.assertEqual(summary.data["meetings_booked"], 0)
        self.assertEqual(summary.data["insights"]["follow_up_rate"], 25)
        self.assertEqual(summary.data["insights"]["meetings_booked"], 0)
        self.assertEqual(summary.data["insights"]["opportunities"], 2)
        self.assertIn("SaaStr 2026", summary.data["events"])
        self.assertTrue(any(day["date"] == "2026-09-24" for day in summary.data["calendar"]))
        self.assertEqual(due.data["count"], 2)
        self.assertEqual(upcoming.data["count"], 1)


def patch_now(frozen):
    from unittest.mock import patch

    return patch("apps.users.api.individual_follow_ups.timezone.now", return_value=frozen)
