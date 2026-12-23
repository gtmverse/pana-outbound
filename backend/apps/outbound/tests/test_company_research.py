"""Company research: website notes Quill writes from. Network and AI are mocked."""

from datetime import timedelta
from unittest.mock import patch

from django.utils import timezone

from apps.leads.models import Lead
from apps.outbound.models import Account
from apps.outbound.services import ai, company_research, prospect_emails, website
from apps.outbound.tests.test_autopilot import AutopilotTestBase, fake_research, search_row

FETCH = "apps.outbound.services.website.fetch_site_text"
RESEARCH = "apps.outbound.services.ai.research_company"


class ResearchForTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.account = Account.objects.create(
            workspace=self.workspace, name="Bonsai", domain="bonsai.io", website_url="https://www.bonsai.io"
        )
        self.profile = {"company_name": "Seller", "offering": "Outbound on autopilot", "summary": "ignored"}

    def test_reads_the_site_once_per_company(self):
        with patch(FETCH, return_value="Bonsai site") as fetch, patch(RESEARCH, side_effect=fake_research) as notes:
            first = company_research.research_for(self.account, self.profile)
            again = company_research.research_for(self.account, self.profile)
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(notes.call_count, 1)
        self.assertEqual(fetch.call_args.args[0], "https://www.bonsai.io")
        self.assertEqual(notes.call_args.kwargs["seller"], {"company_name": "Seller", "offering": "Outbound on autopilot"})
        self.assertEqual(first["details"], ["Bonsai launched usage-based invoicing."])
        self.assertEqual(first["source_url"], "https://www.bonsai.io")
        self.assertEqual(again, first)
        self.account.refresh_from_db()
        self.assertIsNotNone(self.account.researched_at)

    def test_old_research_is_refreshed(self):
        self.account.research = {"what_they_do": "old"}
        self.account.researched_at = timezone.now() - company_research.RESEARCH_TTL - timedelta(days=1)
        self.account.save()
        with patch(FETCH, return_value="Bonsai site"), patch(RESEARCH, side_effect=fake_research):
            notes = company_research.research_for(self.account, self.profile)
        self.assertEqual(notes["what_they_do"], "Bonsai sells billing software.")

    def test_unreadable_site_is_remembered_as_empty(self):
        with patch(FETCH, side_effect=website.WebsiteFetchError("nope")) as fetch, patch(RESEARCH) as notes:
            self.assertEqual(company_research.research_for(self.account, self.profile), {})
            self.assertEqual(company_research.research_for(self.account, self.profile), {})
        self.assertEqual(fetch.call_count, 1)
        notes.assert_not_called()

    def test_ai_failure_is_retried_later(self):
        with patch(FETCH, return_value="Bonsai site"), patch(RESEARCH, side_effect=ai.AIError("busy")):
            self.assertEqual(company_research.research_for(self.account, self.profile), {})
        self.account.refresh_from_db()
        self.assertIsNone(self.account.researched_at)

    def test_falls_back_to_the_domain(self):
        self.account.website_url = ""
        self.account.save()
        with patch(FETCH, return_value="Bonsai site") as fetch, patch(RESEARCH, side_effect=fake_research):
            company_research.research_for(self.account, self.profile)
        self.assertEqual(fetch.call_args.args[0], "https://bonsai.io")

    def test_nothing_to_read(self):
        self.assertEqual(company_research.research_for(None, self.profile), {})
        bare = Account.objects.create(workspace=self.workspace, name="No site")
        with patch(FETCH) as fetch:
            self.assertEqual(company_research.research_for(bare, self.profile), {})
        fetch.assert_not_called()


class ResearchInWritingTests(AutopilotTestBase):
    def test_quill_gets_the_research_and_the_tab_shows_it(self):
        seen = {}

        def writer(**kw):
            seen.update(kw)
            from apps.outbound.tests.test_autopilot import fake_prospect_emails

            return fake_prospect_emails(**kw)

        self.writer = writer
        self.run_tick([search_row(1)])
        research = seen["prospect"]["company_research"]
        self.assertEqual(research["details"], ["Acme 1 launched usage-based invoicing."])
        self.assertNotIn("source_url", research)

        lead = Lead.objects.get(apollo_person_id="ap1")
        shown = prospect_emails.thread(self.workspace.id, lead)["research"]
        self.assertEqual(shown["company"], "Acme 1")
        self.assertEqual(shown["source_url"], "https://acme1.io")
        self.assertEqual(shown["angles"], ["New product launch needs pipeline."])

    def test_writing_goes_ahead_without_research(self):
        seen = {}

        def writer(**kw):
            seen.update(kw)
            from apps.outbound.tests.test_autopilot import fake_prospect_emails

            return fake_prospect_emails(**kw)

        def unreadable(url, **kw):
            raise website.WebsiteFetchError("down")

        self.writer = writer
        self.site = unreadable
        self.run_tick([search_row(1)])
        self.assertNotIn("company_research", seen["prospect"])
        lead = Lead.objects.get(apollo_person_id="ap1")
        self.assertTrue(((lead.raw_payload or {}).get("outbound") or {}).get("emails"))
        self.assertIsNone(prospect_emails.thread(self.workspace.id, lead)["research"])


class ProspectFactsTests(AutopilotTestBase):
    def test_role_seniority_and_country_reach_quill(self):
        from apps.outbound.services.autopilot import prospect_facts

        start = (timezone.now() - timedelta(days=95)).date().isoformat()
        full = {
            "name": "Robyn Lee", "title": "VP Sales", "seniority": "vp", "departments": ["master_sales"],
            "city": "Leeds", "state": "England", "country": "United Kingdom",
            "organization_id": "org1",
            "organization": {"id": "org1", "name": "SafetyChain", "founded_year": 2005,
                             "organization_headcount_twelve_month_growth": 0.18, "technology_names": ["Salesforce"]},
            "employment_history": [
                {"title": "VP Sales", "organization_id": "org1", "organization_name": "SafetyChain",
                 "start_date": start, "current": True},
                {"title": "Sales Director", "organization_name": "Old Co", "start_date": "2018-01-01",
                 "end_date": "2026-08-01", "current": False},
                {"title": "Rep", "organization_name": "Older Co", "start_date": "2012-01-01",
                 "end_date": "2017-12-01", "current": False},
            ],
        }
        facts = prospect_facts(full)
        self.assertEqual(facts["seniority"], "vp")
        self.assertEqual(facts["departments"], ["master sales"])
        self.assertEqual(facts["country"], "United Kingdom")
        self.assertEqual(facts["location"], "Leeds, England, United Kingdom")
        self.assertIn(facts["months_in_current_role"], (2, 3, 4))
        self.assertEqual(facts["previous_role"], "Sales Director at Old Co")
        self.assertEqual(facts["company_headcount_growth_12m"], "18%")
        self.assertEqual(facts["company_tech"], ["Salesforce"])
        self.assertNotIn("headline", facts)  # empty values are left out


class ProspectTimezoneTests(AutopilotTestBase):
    def test_unlocked_prospect_keeps_their_time_zone(self):
        from apps.outbound.tests.test_autopilot import full_person

        def unlock(apollo_id, workspace_id=None):
            return {**full_person(apollo_id), "time_zone": "America/Chicago", "country": "United States"}

        self.run_tick([search_row(1)], unlock=unlock)
        lead = Lead.objects.get(apollo_person_id="ap1")
        self.assertEqual(lead.local_timezone, "America/Chicago")

