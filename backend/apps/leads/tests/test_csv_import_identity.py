"""CSV import: email optional, Company required, First Name + Company dedup —
against the workspace and within the file itself (rows queued for the final
bulk_create are invisible to the database)."""

from unittest.mock import patch

from django.test import TestCase

from apps.leads.models import Lead, Person
from apps.leads.services.csv_field_mapper import validate_user_mapping
from apps.leads.services.csv_import import run_bulk_lead_import
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

MAPPING = {
    "First Name": "first_name",
    "Last Name": "last_name",
    "Company": "company",
    "Email": "email",
}


def row(first="", company="", email="", last=""):
    return {"First Name": first, "Last Name": last, "Company": company, "Email": email}


class CsvImportIdentityTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="csv-identity@example.com", password="pw")
        self.workspace = Workspace.objects.create(name="CSV Identity WS")
        WorkspaceMembership.objects.create(user=self.user, workspace=self.workspace, role="owner")

    def run_import(self, rows, **kwargs):
        return run_bulk_lead_import(
            rows, MAPPING, event=None, user=self.user,
            workspace_id=self.workspace.id, **kwargs,
        )

    def leads(self):
        return Lead.objects.filter(workspace=self.workspace)

    def test_rows_with_email_import(self):
        result = self.run_import([row("John", "ABC Technologies", "john@abc.com", "Smith")])
        self.assertEqual(result["created_count"], 1)
        lead = self.leads().get()
        self.assertEqual(lead.email, "john@abc.com")
        self.assertEqual(lead.person.primary_email, "john@abc.com")

    def test_rows_without_email_import(self):
        result = self.run_import([
            row("John", "ABC Technologies", last="Smith"),
            row("David", "XYZ Corporation", last="Peter"),
        ])
        self.assertEqual(result["created_count"], 2)
        self.assertEqual(result["errors"], [])
        self.assertFalse(self.leads().exclude(email__isnull=True).exists())

    def test_row_without_company_is_an_error(self):
        result = self.run_import([
            row("John", "   ", "john@abc.com"),
            row("David", "XYZ Corporation"),
        ])
        self.assertEqual(result["created_count"], 1)
        self.assertEqual(result["errors"], [{"row": 1, "error": "Company is required"}])
        self.assertFalse(self.leads().filter(first_name="John").exists())

    def test_row_without_first_name_is_an_error(self):
        result = self.run_import([row("", "ABC Technologies", "x@abc.com")])
        self.assertEqual(result["created_count"], 0)
        self.assertEqual(result["errors"][0]["error"], "First Name is required")

    def test_full_name_supplies_the_first_name(self):
        result = run_bulk_lead_import(
            [{"Name": "John Smith", "Company": "ABC Technologies"}],
            {"Name": "display_name", "Company": "company"},
            event=None, user=self.user, workspace_id=self.workspace.id,
        )
        self.assertEqual(result["created_count"], 1)
        self.assertEqual(self.leads().get().first_name, "John")

    def test_duplicate_identity_within_the_file_is_one_lead(self):
        result = self.run_import([
            row("John", "ABC Technologies"),
            row("John", "ABC Technologies", "john@abc.com"),
        ])
        self.assertEqual(result["created_count"], 1)
        self.assertEqual(result["recaptured_count"], 1)
        lead = self.leads().get()
        # The second row's email lands on the lead the first row made.
        self.assertEqual(lead.email, "john@abc.com")
        self.assertEqual(lead.person.primary_email, "john@abc.com")
        self.assertEqual(result["lead_ids"], [str(lead.id)])

    def test_duplicate_rows_with_different_emails_keep_both(self):
        result = self.run_import([
            row("John", "ABC Technologies", "john@abc.com"),
            row("John", "ABC Technologies", "john@gmail.com"),
        ])
        self.assertEqual(result["created_count"], 1)
        self.assertEqual(result["recaptured_count"], 1)
        lead = self.leads().get()
        self.assertEqual(lead.email, "john@abc.com")
        self.assertEqual([e["value"] for e in lead.additional_emails], ["john@gmail.com"])

    def test_existing_email_less_lead_gains_email_from_csv(self):
        person = Person.objects.create(full_name="John Smith")
        existing = Lead.objects.create(
            workspace=self.workspace, person=person, first_name="John",
            last_name="Smith", company="ABC Technologies", source="manual",
        )
        result = self.run_import([row("John", "ABC Technologies", "john@abc.com", "Smith")])
        self.assertEqual(result["created_count"], 0)
        self.assertEqual(result["recaptured_count"], 1)
        existing.refresh_from_db()
        self.assertEqual(existing.email, "john@abc.com")
        self.assertEqual(existing.person_id, person.id)
        person.refresh_from_db()
        self.assertEqual(person.primary_email, "john@abc.com")
        self.assertEqual(self.leads().count(), 1)

    def test_case_and_whitespace_variants_are_one_lead(self):
        result = self.run_import([
            row("John", "ABC Technologies"),
            row("john", "abc technologies"),
            row(" JOHN ", "  ABC   TECHNOLOGIES "),
        ])
        self.assertEqual(result["created_count"], 1)
        self.assertEqual(result["recaptured_count"], 2)
        self.assertEqual(self.leads().get().company, "ABC Technologies")

    def test_same_first_name_different_last_name_is_two_leads(self):
        result = self.run_import([
            row("John", "ABC Technologies", last="Smith"),
            row("John", "ABC Technologies", last="Doe"),
        ])
        self.assertEqual(result["created_count"], 2)
        self.assertEqual(result["recaptured_count"], 0)

    def test_same_email_different_identity_in_the_file_is_skipped(self):
        result = self.run_import([
            row("John", "ABC Technologies", "john@gmail.com"),
            row("David", "XYZ Technologies", "John@Gmail.com"),
        ])
        self.assertEqual((result["created_count"], result["recaptured_count"]), (1, 0))
        john = self.leads().get()
        self.assertEqual(john.first_name, "John")
        self.assertEqual(john.company, "ABC Technologies")
        self.assertEqual(result["errors"], [])
        self.assertEqual(result["duplicate_email_rows"], [{
            "row": 2,
            "email": "john@gmail.com",
            "existing_lead_id": str(john.id),
            "existing_lead": "John, ABC Technologies",
        }])

    def test_email_on_an_existing_lead_skips_the_row_and_changes_nothing(self):
        person = Person.objects.create(full_name="John", primary_email="john@gmail.com")
        john = Lead.objects.create(
            workspace=self.workspace, person=person, first_name="John",
            display_name="John", company="ABC Technologies", email="john@gmail.com",
            phone="", source="manual",
        )
        result = run_bulk_lead_import(
            [{**row("David", "XYZ Technologies", "john@gmail.com"), "Phone": "+15550001111"}],
            {**MAPPING, "Phone": "phone"},
            event=None, user=self.user, workspace_id=self.workspace.id,
        )
        self.assertEqual((result["created_count"], result["recaptured_count"]), (0, 0))
        self.assertEqual(
            [r["existing_lead_id"] for r in result["duplicate_email_rows"]], [str(john.id)],
        )
        self.assertIn("Skipped 1 row", result["message"])
        john.refresh_from_db()
        self.assertEqual((john.first_name, john.company, john.phone), ("John", "ABC Technologies", ""))
        self.assertEqual(self.leads().count(), 1)

    def test_email_on_another_leads_person_skips_the_row(self):
        person = Person.objects.create(full_name="John", primary_email="john@gmail.com")
        Lead.objects.create(
            workspace=self.workspace, person=person, first_name="John",
            company="ABC Technologies", source="manual",
        )
        result = self.run_import([row("David", "XYZ Technologies", "john@gmail.com")])
        self.assertEqual(result["created_count"], 0)
        self.assertEqual(len(result["duplicate_email_rows"]), 1)

    def test_email_gained_earlier_in_the_file_is_checked(self):
        result = self.run_import([
            row("John", "ABC Technologies"),
            row("John", "ABC Technologies", "john@gmail.com"),
            row("David", "XYZ Technologies", "john@gmail.com"),
        ])
        self.assertEqual((result["created_count"], result["recaptured_count"]), (1, 1))
        self.assertEqual([r["row"] for r in result["duplicate_email_rows"]], [3])

    def test_name_and_company_match_wins_over_the_email_check(self):
        Lead.objects.create(
            workspace=self.workspace, person=Person.objects.create(full_name="David"),
            first_name="David", company="XYZ Technologies", source="manual",
        )
        Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name="John", primary_email="john@gmail.com"),
            first_name="John", company="ABC Technologies", email="john@gmail.com",
            source="manual",
        )
        result = self.run_import([row("David", "XYZ Technologies", "john@gmail.com")])
        self.assertEqual(result["recaptured_count"], 1)
        self.assertEqual(result["duplicate_email_rows"], [])

    def test_enrichment_is_queued_for_leads_without_email(self):
        with patch("apps.leads.tasks.schedule_missing_email_enrichment", return_value=1) as schedule:
            result = self.run_import(
                [row("John", "ABC Technologies"), row("Jane", "Globex", "jane@globex.com")],
                enrich_missing_emails=True,
            )
        self.assertEqual(result["enrichment_queued_count"], 1)
        queued = [str(i) for i in schedule.call_args.args[0]]
        self.assertEqual(queued, [str(self.leads().get(first_name="John").id)])

    def test_enrichment_is_not_queued_unless_asked(self):
        with patch("apps.leads.tasks.schedule_missing_email_enrichment") as schedule:
            result = self.run_import([row("John", "ABC Technologies")])
        schedule.assert_not_called()
        self.assertEqual(result["enrichment_queued_count"], 0)


class CsvMappingValidationTests(TestCase):
    def test_email_is_optional_first_name_and_company_required(self):
        headers = ["First Name", "Company", "Email"]
        _, err = validate_user_mapping({"First Name": "first_name", "Company": "company"}, headers)
        self.assertIsNone(err)
        _, err = validate_user_mapping({"First Name": "first_name", "Email": "email"}, headers)
        self.assertIn("Company", err)
        _, err = validate_user_mapping({"Company": "company", "Email": "email"}, headers)
        self.assertIn("First Name", err)
