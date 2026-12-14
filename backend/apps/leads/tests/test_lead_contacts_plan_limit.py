"""Contacts quota on Add Lead (POST /leads/).

Pay as you go has no contact cap; a contract cap set by plan override is
always enforced.
"""

from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.billing.models import WorkspacePlanOverride
from apps.leads.models import Lead, Person
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class LeadContactsPlanLimitTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email="owner@contactlimit.com",
            password="SecurePass123!",
            name="Owner",
        )
        self.workspace = Workspace.objects.create(
            name="Contact Limit Co",
            owner=self.owner,
            plan_tier="free",
            plan_segment="team",
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role="admin",
            is_active=True,
        )
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            limit_overrides={"contacts": 10},
        )
        self.client.force_authenticate(user=self.owner)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    def _seed_leads(self, count):
        for i in range(count):
            email = f"c{i}@contactlimit.com"
            person = Person.objects.create(primary_email=email)
            Lead.objects.create(
                workspace=self.workspace,
                person=person,
                email=email,
                first_name=f"Contact{i}",
                last_name="Seed",
                company="Acme",
                source="manual",
                captured_by=self.owner,
            )

    def _post_lead(self, email, **extra):
        payload = {
            "email": email,
            "first_name": "New",
            "last_name": "Lead",
            "company": "Acme",
            "source": "manual",
        }
        payload.update(extra)
        return self.client.post(self.url, payload, format="json")

    def test_capped_workspace_allows_the_tenth_lead(self):
        self._seed_leads(9)

        response = self._post_lead("tenth@contactlimit.com")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 10)

    def test_capped_workspace_blocks_the_eleventh_lead(self):
        self._seed_leads(10)

        response = self._post_lead("eleventh@contactlimit.com")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "quota_exceeded")
        self.assertEqual(response.data["limit_key"], "contacts")
        self.assertEqual(response.data["limit"], 10)
        self.assertEqual(response.data["used"], 10)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 10)

    def test_duplicate_of_existing_lead_is_allowed_at_limit(self):
        self._seed_leads(10)
        existing_email = "c0@contactlimit.com"

        # Same First Name + Company as a seeded lead: returns it, not a new contact.
        response = self._post_lead(existing_email, first_name="contact0", last_name="seed")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertIs(response.data.get("duplicate"), True)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 10)

    def test_pay_as_you_go_has_no_contact_cap(self):
        WorkspacePlanOverride.objects.filter(workspace=self.workspace).delete()
        self._seed_leads(10)

        response = self._post_lead("eleventh@contactlimit.com")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 11)
