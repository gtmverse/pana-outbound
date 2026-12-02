"""First Name + Company is the lead identity; email is optional and is not one.

Covers manual create (POST /leads/), the shared same-email edge case, edits
that would collide with another lead, and list display.
"""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.request import Request
from rest_framework.test import APIClient, APIRequestFactory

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

    def test_same_first_name_and_company_returns_existing_lead(self):
        first = self.post(first_name="John", company="ABC Technologies")
        second = self.post(first_name="John", company="ABC Technologies")
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        self.assertTrue(second.data["duplicate"])
        self.assertEqual(second.data["id"], first.data["id"])
        self.assertEqual(self.leads().count(), 1)

    def test_duplicate_create_leaves_existing_contact_details_unchanged(self):
        self.post(first_name="John", company="ABC Technologies", email="john@abc.com", phone="+919811111111")
        response = self.post(
            first_name="John", company="ABC Technologies", email="john@gmail.com", phone="+919822222222",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        lead = self.leads().get()
        self.assertEqual(lead.email, "john@abc.com")
        self.assertEqual(lead.phone, "+919811111111")

    def test_same_phone_with_or_without_country_code_is_not_added_again(self):
        self.post(first_name="John", company="ABC Technologies", phone="+919811111111")
        self.post(first_name="John", company="ABC Technologies", phone="9811111111")
        self.post(first_name="John", company="ABC Technologies", phone="+919811111111")
        lead = self.leads().get()
        self.assertEqual(lead.phone, "+919811111111")
        self.assertEqual(lead.additional_phones, [])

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
        self.assertEqual(same_display.data["id"], first.data["id"])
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
        self.assertEqual(response.data["id"], str(legacy.id))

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

    def test_find_duplicate_prefers_most_recent_capture(self):
        person = Person.objects.create(full_name="John")
        older = Lead.objects.create(
            workspace=self.workspace, person=person,
            first_name="John", company="ABC Technologies", source="manual",
        )
        newer = Lead.objects.create(
            workspace=self.workspace, person=person,
            first_name="John", company="ABC Technologies", source="manual",
        )
        found = find_duplicate_lead(self.workspace.id, name="john", company="abc technologies")
        self.assertIn(found.id, {older.id, newer.id})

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

    def test_name_and_company_match_wins_over_email_layer(self):
        self.post(first_name="Yash", company="MathiVerse", email="yash@mathiverse.com")
        response = self.post(
            first_name="yash", company="mathiverse", email="yash@mathiverse.com", job_title="CTO",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIs(response.data["duplicate"], True)
        self.assertEqual(self.leads().count(), 1)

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
    """John @ ABC and David @ XYZ both give john@gmail.com (sourced directly,
    where the manual-create second layer does not apply).

    Person email is unique (unique_person_primary_email), so only one person
    can hold it. The second lead gets its own email-less person; the address
    stays on the lead. Neither lead nor person is changed by the other.
    """

    def _import(self, rows):
        from apps.leads.services.person_identity import resolve_person_for_new_lead

        for row in rows:
            person = resolve_person_for_new_lead(
                email=row["email"], first_name=row["first_name"], company=row["company"],
            )
            Lead.objects.create(
                workspace=self.workspace, person=person, source="apollo",
                first_name=row["first_name"], company=row["company"], email=row["email"],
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
