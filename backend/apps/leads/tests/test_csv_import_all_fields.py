"""CSV import fills every lead field a person can enter, not just contact basics.

The mapping dialog offered eight fields (email, phone, names, company, job
title, event), so a 33-column export from the lead form lost most of each row:
status, owner, qualification, follow-up, tags, notes, socials. The header and
first row below are from such an export.
"""

import io
from datetime import datetime

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.leads.models.note import LeadNote
from apps.leads.models.workspace_contact import WorkspaceContact
from apps.leads.services.csv_field_mapper import get_rule_based_mapping
from apps.leads.services.csv_import import (
    build_preview_payload,
    parse_csv_upload,
    run_bulk_lead_import,
)
from apps.leads.services.csv_import_fields import (
    ImportValueResolver,
    _parse_follow_up,
    field_options,
)
from apps.tags.models import Tag
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

LEAD_FORM_EXPORT = (
    "First Name,Last Name,Display Name,Email,Phone Number,Company,Job Title,"
    "Website,Event,Assign to Sales Rep,Status,LinkedIn URL,Twitter URL,"
    "Instagram URL,Facebook URL,Company Name,Company Size,Industry,"
    "Annual Revenue,Lead Type,Interested In,Decision Role,Budget,Timeline,"
    "Lead Score,Next Follow Up,Next Action,Detailed Next Action,Notes,"
    "Preferred Mode of Communication,Reminder,Consent Given,Custom Tags\n"
    "Rahul,Menon,Rahul Menon,rahul.menon@brightforge.io,+1 415 555 0142,"
    "BrightForge Analytics,VP Marketing,https://brightforge.io,"
    "Global MarTech Summit,Ananya A M,New,"
    "https://linkedin.com/in/rahulmenon-test,https://twitter.com/rahulmenon_test,"
    ",,BrightForge Analytics,51-200,SaaS / Analytics,$5M-$10M,Hot,"
    "Product Demo,Decision Maker,$10K-$25K,0-3 months,85,2026-10-02,"
    "Schedule Demo Call,Send calendar invite for a 30-min walkthrough,"
    '"Met at booth 214; very engaged",Email,1 day before,Yes,vip;demo-booked\n'
)


def _parse(csv_text: str):
    return parse_csv_upload(io.BytesIO(csv_text.encode("utf-8")))


class AutoMappingTests(SimpleTestCase):
    def test_every_lead_form_column_gets_a_field(self):
        _, headers = _parse(LEAD_FORM_EXPORT)
        mapping = get_rule_based_mapping(headers)

        self.assertEqual(set(mapping), set(headers))
        self.assertEqual(mapping["Assign to Sales Rep"], "assigned_to")
        self.assertEqual(mapping["Lead Type"], "event_interest_level")
        self.assertEqual(mapping["Preferred Mode of Communication"], "preferred_contact_method")
        self.assertEqual(mapping["Custom Tags"], "tags")
        self.assertEqual(mapping["Next Follow Up"], "next_follow_up_date")
        self.assertEqual(mapping["Phone Number"], "phone")
        self.assertEqual(mapping["Company Name"], "company")

    def test_a_column_named_after_email_is_not_taken_as_the_email(self):
        mapping = get_rule_based_mapping(["Email", "Email Consent"])
        self.assertEqual(mapping["Email"], "email")
        self.assertEqual(mapping["Email Consent"], "consent_given")

    def test_second_email_column_still_falls_back_to_email(self):
        mapping = get_rule_based_mapping(["Email", "Email (work)"])
        self.assertEqual(mapping["Email (work)"], "email")

    def test_preview_lists_the_fields_for_the_dialog(self):
        rows, headers = _parse(LEAD_FORM_EXPORT)
        payload = build_preview_payload(rows, headers)
        keys = [f["value"] for f in payload["fields"]]
        self.assertEqual(keys, [f["value"] for f in field_options()])
        self.assertIn("linkedin_url", keys)
        self.assertNotIn("source", keys)  # system-set, not importable
        self.assertNotIn("created_at", keys)


class ValueParsingTests(SimpleTestCase):
    """Choice values rarely match our labels exactly; ranges map to the
    bucket that holds them."""

    def _resolve(self, key, raw):
        resolver = ImportValueResolver(workspace_id=None)
        row = resolver.resolve_row({"col": raw}, {"col": key})
        return row.fields.get(key), resolver.warnings()

    def test_ranges_land_in_the_bucket_that_holds_them(self):
        cases = {
            ("company_size", "51-200"): "mid_market",
            ("company_size", "1-10"): "startup",
            ("company_size", "500+"): "enterprise",
            ("company_size", "Enterprise (500+)"): "enterprise",
            ("annual_revenue", "$5M-$10M"): "1m_10m",
            ("annual_revenue", "$50M-$100M"): "50m_plus",
            ("annual_revenue", "Under $1M"): "under_1m",
            ("deal_budget_range", "$10K-$25K"): "5k_20k",
            ("deal_budget_range", "$25K-$50K"): "20k_50k",
            ("deal_budget_range", "$10-25K"): "5k_20k",
            ("deal_budget_range", "100k+"): "100k_plus",
            ("purchase_timeline", "0-3 months"): "1_3_months",
            ("purchase_timeline", "3-6 months"): "3_6_months",
            ("purchase_timeline", "6-12 months"): "future",
            ("purchase_timeline", "12+ months"): "future",
            ("purchase_timeline", "Within 30 days"): "0_30_days",
            ("purchase_timeline", "Immediately"): "immediate",
            ("purchase_timeline", "almost 2 weeks"): "0_30_days",
            ("deal_budget_range", "Not Disclosed"): "unknown",
        }
        for (key, raw), expected in cases.items():
            with self.subTest(key=key, raw=raw):
                self.assertEqual(self._resolve(key, raw)[0], expected)

    def test_labels_and_near_labels_match(self):
        cases = {
            ("next_action", "Schedule Demo Call"): "schedule_demo",
            ("next_action", "Send Follow-up Email"): "email",
            ("event_interest_level", "Hot"): "hot",
            ("event_interest_level", "medium"): "warm",
            ("decision_role", "Decision Maker"): "decision_maker",
            ("preferred_contact_method", "WhatsApp"): "whatsapp",
            ("follow_up_reminder", "1 day before"): "1_day_before",
        }
        for (key, raw), expected in cases.items():
            with self.subTest(key=key, raw=raw):
                self.assertEqual(self._resolve(key, raw)[0], expected)

    def test_a_number_is_not_mistaken_for_a_nearby_option(self):
        value, warnings = self._resolve("follow_up_reminder", "11 days before")
        self.assertIsNone(value)
        self.assertEqual(warnings[0]["value"], "11 days before")

    def test_unknown_values_are_reported_not_guessed(self):
        value, warnings = self._resolve("next_action", "Share pricing tiers")
        self.assertIsNone(value)
        self.assertEqual(
            warnings,
            [{"field": "Next Action", "value": "Share pricing tiers", "rows": 1}],
        )

    def test_head_count_takes_a_number_but_not_a_range(self):
        self.assertEqual(self._resolve("employee_count", "1,200")[0], 1200)
        self.assertEqual(self._resolve("employee_count", "1.2k")[0], 1200)
        self.assertIsNone(self._resolve("employee_count", "51-200")[0])
        self.assertIsNone(self._resolve("employee_count", "500+")[0])

    def test_score_outside_0_to_100_is_skipped(self):
        self.assertEqual(self._resolve("lead_score", "85%")[0], 85)
        self.assertIsNone(self._resolve("lead_score", "850")[0])

    def test_social_handles_become_urls(self):
        self.assertEqual(
            self._resolve("twitter_url", "@rahul")[0], "https://twitter.com/rahul"
        )
        self.assertEqual(
            self._resolve("linkedin_url", "linkedin.com/in/rahul")[0],
            "https://linkedin.com/in/rahul",
        )

    def test_consent_is_recorded_never_withdrawn(self):
        self.assertTrue(self._resolve("consent_given", "Yes")[0])
        value, warnings = self._resolve("consent_given", "No")
        self.assertIsNone(value)
        self.assertEqual(warnings, [])

    def test_follow_up_dates(self):
        iso = _parse_follow_up("2026-10-02")
        self.assertEqual(timezone.localtime(iso).date(), datetime(2026, 10, 2).date())
        self.assertEqual(_parse_follow_up("25/10/2026").date().month, 10)
        self.assertEqual(_parse_follow_up("10/25/2026").date().day, 25)
        self.assertIsNotNone(_parse_follow_up("2 Oct 2026"))
        # 03/04/2026 could be March or April — refuse rather than guess.
        self.assertIsNone(_parse_follow_up("03/04/2026"))
        self.assertIsNone(_parse_follow_up("2026-02-30"))


class ImportAllFieldsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="importer@example.com", password="pw", name="Importer",
        )
        self.rep = User.objects.create_user(
            email="ananya@example.com", password="pw", name="Ananya A M",
        )
        self.workspace = Workspace.objects.create(name="Import WS")
        for user in (self.user, self.rep):
            WorkspaceMembership.objects.create(
                user=user, workspace=self.workspace, role="admin", is_active=True,
            )

    def _import(self, csv_text, mapping=None):
        rows, headers = _parse(csv_text)
        return run_bulk_lead_import(
            rows,
            mapping or get_rule_based_mapping(headers),
            event=None,
            user=self.user,
            workspace_id=self.workspace.id,
        )

    def test_lead_form_export_fills_every_field(self):
        result = self._import(LEAD_FORM_EXPORT)

        self.assertEqual(result["created_count"], 1)
        self.assertEqual(result["warnings"], [])
        lead = Lead.objects.get(workspace=self.workspace)

        self.assertEqual(lead.status, "new")
        self.assertEqual(lead.assigned_to, self.rep)
        self.assertEqual(lead.website, "https://brightforge.io")
        self.assertEqual(lead.linkedin_url, "https://linkedin.com/in/rahulmenon-test")
        self.assertEqual(lead.twitter_url, "https://twitter.com/rahulmenon_test")
        self.assertEqual(lead.instagram_url, "")
        self.assertEqual(lead.company_size, "mid_market")
        self.assertEqual(lead.industry, "SaaS / Analytics")
        self.assertEqual(lead.annual_revenue, "1m_10m")
        self.assertEqual(lead.event_interest_level, "hot")
        self.assertEqual(lead.interested_in, ["product_demo"])
        self.assertEqual(lead.decision_role, "decision_maker")
        self.assertTrue(lead.decision_maker)
        self.assertEqual(lead.deal_budget_range, "5k_20k")
        self.assertEqual(lead.purchase_timeline, "1_3_months")
        self.assertEqual(lead.lead_score, 85)
        self.assertEqual(
            timezone.localtime(lead.next_follow_up_date).date().isoformat(),
            "2026-10-02",
        )
        self.assertEqual(lead.next_action, "schedule_demo")
        self.assertTrue(lead.detailed_next_action.startswith("Send calendar invite"))
        self.assertEqual(lead.preferred_contact_method, "email")
        self.assertEqual(lead.follow_up_reminder, "1_day_before")
        self.assertTrue(lead.consent_given)
        self.assertIsNotNone(lead.consent_at)
        self.assertEqual(lead.event_name, "Global MarTech Summit")

        self.assertEqual([t["title"] for t in lead.tags], ["vip", "demo-booked"])
        self.assertEqual(
            Tag.objects.filter(workspace=self.workspace).count(), 2,
        )
        # The Notes column reads the notes thread.
        self.assertEqual(
            LeadNote.objects.get(lead=lead).body, "Met at booth 214; very engaged"
        )

    def test_existing_workspace_tag_is_reused_case_insensitively(self):
        vip = Tag.objects.create(workspace=self.workspace, title="VIP", color="#EF4444")
        self._import("First Name,Company,Email,Tags\nA,Acme,a@example.com,vip\n")
        lead = Lead.objects.get(workspace=self.workspace)
        self.assertEqual(lead.tags, [{"tag_id": str(vip.tag_id), "title": "VIP", "color": "#EF4444"}])
        self.assertEqual(Tag.objects.filter(workspace=self.workspace).count(), 1)

    def test_status_matches_name_or_slug_and_unknown_falls_back(self):
        self._import(
            "First Name,Company,Email,Status\n"
            "A,Acme,a@example.com,contacted\nB,Acme,b@example.com,Hot Prospect\n"
        )
        by_email = dict(
            Lead.objects.filter(workspace=self.workspace).values_list("email", "status")
        )
        self.assertEqual(by_email["a@example.com"], "contacted")
        self.assertEqual(by_email["b@example.com"], "new")

    def test_skipped_values_are_counted_per_value(self):
        result = self._import(
            "First Name,Company,Email,Status,Assigned To\n"
            "A,Acme,a@example.com,Hot Prospect,nobody@example.com\n"
            "B,Acme,b@example.com,Hot Prospect,\n"
        )
        self.assertIn({"field": "Status", "value": "Hot Prospect", "rows": 2}, result["warnings"])
        self.assertIn(
            {"field": "Assigned To", "value": "nobody@example.com", "rows": 1},
            result["warnings"],
        )

    def test_utm_values_land_where_the_table_columns_read_them(self):
        self._import(
            "First Name,Company,Email,UTM Source,UTM ID,Referrer\n"
            "A,Acme,a@example.com,linkedin,camp-9,https://news.example.com/post\n"
        )
        lead = Lead.objects.get(workspace=self.workspace)
        self.assertEqual(lead.utm_source, "linkedin")
        self.assertEqual(lead.referrer_url, "https://news.example.com/post")
        self.assertEqual(
            lead.raw_payload["attribution"],
            {
                "utm_source": "linkedin",
                "utm_id": "camp-9",
                "referrer": "https://news.example.com/post",
            },
        )

    def test_lifecycle_is_set_on_the_contact(self):
        self._import("First Name,Company,Email,Lifecycle\nA,Acme,a@example.com,Opportunity\n")
        lead = Lead.objects.get(workspace=self.workspace)
        contact = WorkspaceContact.objects.get(
            workspace=self.workspace, person=lead.person
        )
        self.assertEqual(contact.pana_lifecycle_stage, "opportunity")

    def test_matching_lead_is_updated_without_losing_what_it_had(self):
        person = Person.objects.create(primary_email="repeat@example.com", full_name="Re Peat")
        old_tag = Tag.objects.create(workspace=self.workspace, title="old", color="#3B82F6")
        existing = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email="repeat@example.com",
            first_name="Re",
            company="Acme",
            source="manual",
            status="new",
            consent_given=True,
            whatsapp_phone="+911111111111",
            tags=[{"tag_id": str(old_tag.tag_id), "title": "old", "color": "#3B82F6"}],
        )

        result = self._import(
            "First Name,Company,Email,Status,Consent Given,WhatsApp Number,Tags,Notes,Industry\n"
            "Re,Acme,repeat@example.com,Contacted,No,+912222222222,old;fresh,Called back,Fintech\n"
        )

        self.assertEqual(result["recaptured_count"], 1)
        existing.refresh_from_db()
        self.assertEqual(existing.status, "contacted")
        self.assertTrue(existing.consent_given)  # "No" never withdraws
        self.assertEqual(existing.whatsapp_phone, "+911111111111")  # only fills blanks
        self.assertEqual([t["title"] for t in existing.tags], ["old", "fresh"])
        self.assertEqual(existing.industry, "Fintech")
        self.assertTrue(LeadNote.objects.filter(lead=existing, body="Called back").exists())

    def test_unmapped_import_still_uses_the_workspace_default_status(self):
        self._import("First Name,Company,Email\nA,Acme,a@example.com\n")
        self.assertEqual(Lead.objects.get(workspace=self.workspace).status, "new")
