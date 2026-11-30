"""First Name + Company is the lead identity; email is optional and is not one.

Covers manual create (POST /leads/), the shared same-email edge case, edits
that would collide with another lead, and list display.
"""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.request import Request
from rest_framework.test import APIClient, APIRequestFactory

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.leads.services.lead_dedup import (
    find_duplicate_lead,
    lead_identity_key,
)
from apps.leads.services.lead_list_queryset import filter_workspace_leads_queryset
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class IdentityKeyTests(TestCase):
    def test_normalizes_case_and_whitespace(self):
        key = lead_identity_key("John", "ABC Technologies")
        self.assertEqual(key, lead_identity_key("john", "abc technologies"))
        self.assertEqual(key, lead_identity_key(" JOHN ", "  ABC   TECHNOLOGIES "))

    def test_name_is_display_name_else_first_and_last(self):
        from apps.leads.services.lead_dedup import lead_identity_name

        self.assertEqual(lead_identity_name("Johnny  Smith", "John", "Smith"), "Johnny Smith")
        self.assertEqual(lead_identity_name("  ", "John", "Smith"), "John Smith")
        self.assertEqual(lead_identity_name("", "John", ""), "John")

    def test_blank_part_has_no_identity(self):
        self.assertIsNone(lead_identity_key("John", "   "))
        self.assertIsNone(lead_identity_key("", "ABC"))


class PersonFirstNameMatchTests(TestCase):
    def match(self, full_name, first_name, email=None):
        from apps.leads.services.person_identity import person_matches_first_name

        return person_matches_first_name(
            Person(full_name=full_name, primary_email=email), first_name,
        )

    def test_same_first_word(self):
        self.assertTrue(self.match("John Smith", "john"))

    def test_other_name_even_when_it_equals_the_email_local_part(self):
        # "John" <john@gmail.com> is a real name, not a placeholder.
        self.assertFalse(self.match("John", "David", email="john@gmail.com"))

    def test_placeholder_names_compare_their_first_part(self):
        self.assertTrue(self.match("john.smith", "John"))
        self.assertTrue(self.match("john@abc.com", "John"))
        self.assertFalse(self.match("john@abc.com", "David"))

    def test_nothing_to_compare(self):
        self.assertTrue(self.match("+919000000001", "David"))
        self.assertTrue(self.match("", "David"))
        self.assertTrue(self.match("John", ""))


class _WorkspaceCase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="identity@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Identity WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="admin", is_active=True,
        )
        self.event_a = Event.objects.create(
            workspace=self.workspace, name="Event A", owner=self.user,
            start_date="2026-06-01", end_date="2026-06-02",
        )
        self.event_b = Event.objects.create(
            workspace=self.workspace, name="Event B", owner=self.user,
            start_date="2026-09-01", end_date="2026-09-02",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    def post(self, **payload):
        return self.client.post(self.url, payload, format="json")

    def leads(self):
        return Lead.objects.filter(workspace=self.workspace)


class ManualCreateIdentityTests(_WorkspaceCase):
    def test_create_with_email_and_company(self):
        response = self.post(first_name="John", company="ABC Technologies", email="john@abc.com")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        lead = self.leads().get()
        self.assertEqual(lead.email, "john@abc.com")
        self.assertEqual(lead.person.primary_email, "john@abc.com")

    def test_create_without_email(self):
        response = self.post(first_name="John", company="ABC Technologies")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        lead = self.leads().get()
        self.assertIsNone(lead.email)
        self.assertIsNone(lead.person.primary_email)

    def test_missing_company_is_rejected(self):
        for company in (None, "", "   "):
            payload = {"first_name": "John", "email": "john@abc.com"}
            if company is not None:
                payload["company"] = company
            response = self.post(**payload)
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertIn("company", response.data)
            self.assertIn("Company is required", response.data["error"])
        self.assertFalse(self.leads().exists())
        self.assertFalse(Person.objects.exists())

    def test_missing_first_name_is_rejected(self):
        response = self.post(first_name=" ", company="ABC Technologies")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("first_name", response.data)

    def test_company_is_trimmed(self):
        self.post(first_name="  John ", company="  ABC   Technologies  ")
        lead = self.leads().get()
        self.assertEqual(lead.company, "ABC Technologies")
        self.assertEqual(lead.first_name, "John")

    def test_same_first_name_and_company_recaptures(self):
        first = self.post(first_name="John", company="ABC Technologies", event=str(self.event_a.id))
        second = self.post(first_name="John", company="ABC Technologies", event=str(self.event_a.id))
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        self.assertTrue(second.data["recaptured"])
        self.assertEqual(second.data["existing_lead_id"], first.data["id"])
        self.assertEqual(self.leads().count(), 1)
        self.assertTrue(
            LeadActivity.objects.filter(action="lead_recaptured", lead_id=first.data["id"]).exists()
        )

    def test_same_identity_different_email_recaptures_and_keeps_both_emails(self):
        self.post(first_name="John", company="ABC Technologies", email="john@abc.com")
        response = self.post(first_name="John", company="ABC Technologies", email="john@gmail.com")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        lead = self.leads().get()
        self.assertEqual(lead.email, "john@abc.com")
        self.assertIn("john@gmail.com", [e["value"] for e in lead.additional_emails])

    def test_same_identity_different_phone_keeps_both_phones(self):
        self.post(first_name="John", company="ABC Technologies", phone="+919811111111")
        response = self.post(first_name="John", company="ABC Technologies", phone="+919822222222")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        lead = self.leads().get()
        self.assertEqual(lead.phone, "+919811111111")
        self.assertEqual([p["value"] for p in lead.additional_phones], ["+919822222222"])

    def test_same_phone_with_or_without_country_code_is_not_added_again(self):
        self.post(first_name="John", company="ABC Technologies", phone="+919811111111")
        self.post(first_name="John", company="ABC Technologies", phone="9811111111")
        self.post(first_name="John", company="ABC Technologies", phone="+919811111111")
        lead = self.leads().get()
        self.assertEqual(lead.phone, "+919811111111")
        self.assertEqual(lead.additional_phones, [])

    def test_empty_phone_is_filled_on_recapture(self):
        self.post(first_name="John", company="ABC Technologies")
        self.post(first_name="John", company="ABC Technologies", phone="+919811111111")
        self.assertEqual(self.leads().get().phone, "+919811111111")

    def test_different_first_name_same_company_is_separate(self):
        self.post(first_name="John", company="ABC Technologies")
        response = self.post(first_name="David", company="ABC Technologies")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(self.leads().count(), 2)

    def test_same_first_name_different_last_name_same_company_is_separate(self):
        smith = self.post(first_name="John", last_name="Smith", company="ABC Technologies")
        doe = self.post(first_name="John", last_name="Doe", company="ABC Technologies")
        self.assertEqual(doe.status_code, status.HTTP_201_CREATED)
        self.assertEqual(self.leads().count(), 2)
        self.assertEqual(Lead.objects.get(id=smith.data["id"]).last_name, "Smith")

    def test_display_name_is_the_name_used(self):
        first = self.post(
            first_name="John", last_name="Smith", display_name="Johnny Smith",
            company="ABC Technologies",
        )
        same_display = self.post(
            first_name="John", last_name="S", display_name=" johnny   SMITH ",
            company="ABC Technologies",
        )
        self.assertEqual(same_display.status_code, status.HTTP_200_OK)
        self.assertEqual(same_display.data["existing_lead_id"], first.data["id"])
        other_display = self.post(
            first_name="John", last_name="Smith", display_name="John Smith",
            company="ABC Technologies",
        )
        self.assertEqual(other_display.status_code, status.HTTP_201_CREATED)

    def test_legacy_lead_without_display_name_matches_first_and_last(self):
        legacy = Lead.objects.create(
            workspace=self.workspace, person=Person.objects.create(full_name="John Smith"),
            first_name="John", last_name="Smith", display_name="",
            company="ABC Technologies", source="manual",
        )
        response = self.post(
            first_name="John", last_name="Smith", display_name="John Smith",
            company="ABC Technologies",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["existing_lead_id"], str(legacy.id))

    def test_same_first_name_different_company_is_separate(self):
        self.post(first_name="John", company="ABC Technologies")
        response = self.post(first_name="John", company="XYZ Technologies")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(self.leads().count(), 2)

    def test_case_and_whitespace_variants_are_one_lead(self):
        self.post(first_name="John", company="ABC Technologies")
        for first, company in (("john", "abc technologies"), (" JOHN ", "  ABC   TECHNOLOGIES ")):
            response = self.post(first_name=first, company=company)
            self.assertEqual(response.status_code, status.HTTP_200_OK, (first, company))
        self.assertEqual(self.leads().count(), 1)

    def test_email_less_lead_gains_email_on_recapture(self):
        created = self.post(first_name="John", company="ABC Technologies", event=str(self.event_a.id))
        lead_id = created.data["id"]
        lead = Lead.objects.get(id=lead_id)
        person_id = lead.person_id
        LeadActivity.objects.create(lead=lead, action="note", details="keep me")

        response = self.post(
            first_name="John", company="ABC Technologies", email="john@abc.com",
            event=str(self.event_a.id),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        lead.refresh_from_db()
        self.assertEqual(str(lead.id), lead_id)
        self.assertEqual(lead.email, "john@abc.com")
        self.assertEqual(lead.person_id, person_id)
        self.assertEqual(lead.person.primary_email, "john@abc.com")
        self.assertTrue(LeadActivity.objects.filter(lead=lead, details="keep me").exists())
        self.assertEqual(self.leads().count(), 1)

    def test_other_event_recaptures_and_moves_the_lead(self):
        self.post(first_name="John", company="ABC Technologies", event=str(self.event_a.id))
        response = self.post(first_name="John", company="ABC Technologies", event=str(self.event_b.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        lead = self.leads().get()
        self.assertEqual(lead.event_id, self.event_b.id)
        activity = LeadActivity.objects.filter(lead=lead, action="lead_recaptured").latest("created_at")
        self.assertEqual(activity.changes.get("previous_event_id"), str(self.event_a.id))

    def test_same_event_lead_is_preferred(self):
        person = Person.objects.create(full_name="John")
        at_b = Lead.objects.create(
            workspace=self.workspace, person=person, event=self.event_b,
            first_name="John", company="ABC Technologies", source="manual",
        )
        Lead.objects.create(
            workspace=self.workspace, person=person, event=self.event_a,
            first_name="John", company="ABC Technologies", source="manual",
        )
        found = find_duplicate_lead(
            self.workspace.id, name="john", company="abc technologies",
            event_id=self.event_b.id,
        )
        self.assertEqual(found.id, at_b.id)

    def test_other_workspace_is_not_a_duplicate(self):
        other = Workspace.objects.create(name="Other WS")
        Lead.objects.create(
            workspace=other, person=Person.objects.create(full_name="John"),
            first_name="John", company="ABC Technologies", source="manual",
        )
        response = self.post(first_name="John", company="ABC Technologies")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)


class SameEmailSecondLayerTests(_WorkspaceCase):
    """Manual create, second duplicate check: no lead has this name +
    company, but one already has the email — open it, change nothing."""

    def test_same_email_other_name_opens_existing_lead_unchanged(self):
        yash = self.post(
            first_name="Yash", company="MathiVerse", email="yash@mathiverse.com",
            phone="+919800000001",
        )
        response = self.post(
            first_name="Yash", last_name="Jadhav", company="MathiVerse",
            email="YASH@mathiverse.com", phone="+919800000002", job_title="CTO",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["duplicate"], "email")
        self.assertFalse(response.data["recaptured"])
        self.assertEqual(response.data["existing_lead_id"], yash.data["id"])
        self.assertEqual(self.leads().count(), 1)

        lead = self.leads().get()
        self.assertEqual(lead.first_name, "Yash")
        self.assertEqual(lead.last_name, "")
        self.assertEqual(lead.job_title, "")
        self.assertEqual(lead.phone, "+919800000001")
        self.assertEqual(lead.additional_phones, [])
        self.assertFalse(LeadActivity.objects.filter(lead=lead, action="lead_recaptured").exists())

    def test_same_email_other_company_opens_existing_lead(self):
        first = self.post(first_name="John", company="ABC Technologies", email="john@gmail.com")
        response = self.post(first_name="David", company="XYZ Technologies", email="john@gmail.com")
        self.assertEqual(response.data["existing_lead_id"], first.data["id"])
        self.assertEqual(self.leads().count(), 1)
        self.assertEqual(self.leads().get().company, "ABC Technologies")

    def test_name_and_company_match_still_recaptures(self):
        self.post(first_name="Yash", company="MathiVerse", email="yash@mathiverse.com")
        response = self.post(
            first_name="yash", company="mathiverse", email="yash@mathiverse.com", job_title="CTO",
        )
        self.assertTrue(response.data["recaptured"])
        self.assertNotIn("duplicate", response.data)
        self.assertEqual(self.leads().get().job_title, "CTO")

    def test_different_email_creates_a_lead(self):
        self.post(first_name="Yash", company="MathiVerse", email="yash@mathiverse.com")
        response = self.post(
            first_name="Yash", last_name="Jadhav", company="MathiVerse",
            email="yash.jadhav@mathiverse.com",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(self.leads().count(), 2)

    def test_no_email_never_opens_another_lead(self):
        self.post(first_name="Yash", company="MathiVerse", email="yash@mathiverse.com")
        response = self.post(first_name="Yash", last_name="Jadhav", company="MathiVerse")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)


class SameEmailDifferentIdentityPersonTests(_WorkspaceCase):
    """John @ ABC and David @ XYZ both give john@gmail.com (card scans, where
    the second layer does not apply).

    Person email is unique (unique_person_primary_email), so only one person
    can hold it. The second lead gets its own email-less person; the address
    stays on the lead. Neither lead nor person is changed by the other.
    """

    def _import(self, rows):
        from apps.leads.services.lead_card_scan_service import (
            create_or_recapture_from_extracted,
        )

        for row in rows:
            create_or_recapture_from_extracted(
                workspace_id=self.workspace.id, event=self.event_a,
                extracted=row, user=self.user, enrich=False,
            )

    def test_two_leads_and_john_keeps_his_person(self):
        self._import([
            {"first_name": "John", "company": "ABC Technologies", "email": "john@gmail.com"},
            {"first_name": "David", "company": "XYZ Technologies", "email": "john@gmail.com"},
        ])
        john_lead = self.leads().get(first_name="John")
        david_lead = self.leads().get(first_name="David")
        self.assertEqual(david_lead.email, "john@gmail.com")
        self.assertNotEqual(john_lead.person_id, david_lead.person_id)
        self.assertEqual(john_lead.person.primary_email, "john@gmail.com")
        self.assertEqual(john_lead.person.full_name, "John")
        self.assertIsNone(david_lead.person.primary_email)
        self.assertEqual(Person.objects.filter(primary_email__iexact="john@gmail.com").count(), 1)

    def test_both_show_in_the_list(self):
        self._import([
            {"first_name": "John", "company": "ABC Technologies", "email": "john@gmail.com"},
            {"first_name": "David", "company": "XYZ Technologies", "email": "john@gmail.com"},
        ])
        request = Request(APIRequestFactory().get(self.url))
        request.user = self.user
        qs = filter_workspace_leads_queryset(
            Lead.objects.filter(workspace=self.workspace), request,
            workspace_id=self.workspace.id,
        )
        self.assertEqual(qs.count(), 2)


class LeadUpdateIdentityTests(_WorkspaceCase):
    def test_rename_onto_another_identity_is_rejected(self):
        self.post(first_name="John", company="ABC Technologies")
        david = self.post(first_name="David", company="ABC Technologies")
        response = self.client.patch(
            f"{self.url}{david.data['id']}/", {"first_name": "john"}, format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("company", response.data)

    def test_clearing_company_is_rejected(self):
        created = self.post(first_name="John", company="ABC Technologies")
        response = self.client.patch(
            f"{self.url}{created.data['id']}/", {"company": "  "}, format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_changing_last_name_onto_another_lead_is_rejected(self):
        self.post(first_name="John", last_name="Smith", company="ABC Technologies")
        doe = self.post(first_name="John", last_name="Doe", company="ABC Technologies")
        response = self.client.patch(
            f"{self.url}{doe.data['id']}/",
            {"last_name": "Smith", "display_name": "John Smith"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unrelated_edit_is_allowed(self):
        created = self.post(first_name="John", company="ABC Technologies")
        response = self.client.patch(
            f"{self.url}{created.data['id']}/", {"job_title": "CTO"}, format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
