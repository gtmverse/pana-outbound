"""Marketing consent: `flt` filter on the lead list and consent_at stamping."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadConsentTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="lead-consent@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Consent WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Consent Summit",
            owner=self.user,
            start_date="2026-06-01",
        )
        self.url = f"/api/v1/{self.workspace.id}/leads/"

        def make_lead(email, *, consent):
            person = Person.objects.create(
                primary_email=email,
                full_name=email.split("@")[0],
            )
            return Lead.objects.create(
                workspace=self.workspace,
                event=self.event,
                person=person,
                first_name=email.split("@")[0],
                last_name="Test",
                email=email,
                source="manual",
                captured_by=self.user,
                consent_given=consent,
            )

        self.yes_lead = make_lead("yes@example.com", consent=True)
        self.no_lead = make_lead("no@example.com", consent=False)
        self.client.force_authenticate(user=self.user)

    def _emails(self, response):
        data = response.json()
        rows = data.get("results", data)
        return {row["email"] for row in rows}

    def test_filter_consent_yes(self):
        response = self.client.get(self.url, {"flt": "consent_given|is|true"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._emails(response), {"yes@example.com"})

    def test_filter_consent_no(self):
        response = self.client.get(self.url, {"flt": "consent_given|is|false"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._emails(response), {"no@example.com"})

    def test_filter_ignores_unparseable_value(self):
        response = self.client.get(self.url, {"flt": "consent_given|is|maybe"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self._emails(response), {"yes@example.com", "no@example.com"},
        )

    def test_list_exposes_consent_given(self):
        response = self.client.get(self.url)
        rows = {row["email"]: row for row in response.json()["results"]}
        self.assertIs(rows["yes@example.com"]["consent_given"], True)
        self.assertIs(rows["no@example.com"]["consent_given"], False)

    def test_granting_consent_stamps_consent_at(self):
        resp = self.client.patch(
            f"{self.url}{self.no_lead.id}/", {"consent_given": True}, format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.no_lead.refresh_from_db()
        self.assertTrue(self.no_lead.consent_given)
        self.assertIsNotNone(self.no_lead.consent_at)

    def test_withdrawing_consent_clears_consent_at(self):
        self.client.patch(
            f"{self.url}{self.no_lead.id}/", {"consent_given": True}, format="json",
        )
        resp = self.client.patch(
            f"{self.url}{self.no_lead.id}/", {"consent_given": False}, format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.no_lead.refresh_from_db()
        self.assertFalse(self.no_lead.consent_given)
        self.assertIsNone(self.no_lead.consent_at)

    def test_resending_consent_keeps_original_consent_at(self):
        self.client.patch(
            f"{self.url}{self.no_lead.id}/", {"consent_given": True}, format="json",
        )
        self.no_lead.refresh_from_db()
        first = self.no_lead.consent_at
        # The edit form sends consent_given on every save.
        self.client.patch(
            f"{self.url}{self.no_lead.id}/", {"consent_given": True}, format="json",
        )
        self.no_lead.refresh_from_db()
        self.assertEqual(self.no_lead.consent_at, first)
