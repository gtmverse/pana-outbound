"""Free-text prospect search: plan, search, website checks and the autopilot gate."""

from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APIClient

from apps.leads.models import Lead
from apps.outbound.models import CampaignLead
from apps.outbound.services.ai import ApolloFilters, Exclusions, Persona, SearchPlan, SiteCheckResult
from apps.outbound.tests.test_autopilot import AutopilotTestBase, search_row

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "prospect-search-tests"}}
CHECK = "Has a free trial button on the website"


def plan_draft(**overrides):
    data = dict(
        name="SaaS with free trials",
        description="Sales leaders at SaaS companies offering a free trial.",
        filters=ApolloFilters(person_titles=["VP Sales"], organization_num_employees_ranges=["51,200"]),
        persona=Persona(pains=["pipeline"], angle="More demos"),
        exclusions=Exclusions(domains=["seller.com"]),
        fit_score=80,
        site_checks=[CHECK],
        notes=["Revenue is not a search filter; it was left out."],
    )
    data.update(overrides)
    return SearchPlan(**data)


def apollo_page(*rows, total=2):
    return {"total_entries": total, "people": list(rows)}


@override_settings(CACHES=LOCMEM)
class ProspectSearchApiTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.url = f"/api/v1/{self.workspace.id}/outbound/prospects/search/"
        self.check_url = f"/api/v1/{self.workspace.id}/outbound/prospects/check-sites/"

    def test_text_is_planned_then_searched(self):
        rows = apollo_page(search_row(1, "acme1.io"), search_row(2, "seller.com"))
        with patch("apps.outbound.services.ai.plan_prospect_search", return_value=plan_draft()) as planner, \
                patch("apps.outbound.services.apollo_sourcing.search_page", return_value=rows):
            resp = self.client.post(self.url, {"text": "SaaS with a free trial, $10M+ revenue"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        planner.assert_called_once()
        body = resp.json()
        self.assertEqual(body["plan"]["site_checks"], [CHECK])
        self.assertEqual(body["plan"]["notes"], ["Revenue is not a search filter; it was left out."])
        self.assertEqual(body["total"], 2)
        # The seller's own domain is excluded.
        self.assertEqual([p["domain"] for p in body["people"]], ["acme1.io"])
        self.assertFalse(body["has_more"])

    def test_edited_plan_runs_without_ai(self):
        plan = plan_draft().model_dump()
        plan["filters"]["person_titles"] = ["CRO"]
        with patch("apps.outbound.services.ai.plan_prospect_search") as planner, \
                patch("apps.outbound.services.apollo_sourcing.search_page", return_value=apollo_page(total=60)) as page:
            resp = self.client.post(self.url, {"plan": plan, "page": 2}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        planner.assert_not_called()
        icp = page.call_args.args[0]
        self.assertEqual(icp.filters["person_titles"], ["CRO"])
        self.assertTrue(icp._state.adding)  # never saved
        self.assertTrue(resp.json()["has_more"])

    def test_plan_without_filters_is_refused(self):
        plan = plan_draft(filters=ApolloFilters()).model_dump()
        resp = self.client.post(self.url, {"plan": plan}, format="json")
        self.assertEqual(resp.status_code, 400)

    def test_site_checks_charge_once_and_cache(self):
        yes = [SiteCheckResult(check=CHECK, answer="yes", evidence="Start free trial")]
        with patch("apps.outbound.services.prospect_search.site_text", return_value="Start free trial"), \
                patch("apps.outbound.services.ai.check_site", return_value=yes) as checker:
            first = self.client.post(self.check_url, {"checks": [CHECK], "domains": ["acme1.io", "www.acme1.io"]}, format="json")
            again = self.client.post(self.check_url, {"checks": [CHECK], "domains": ["acme1.io"]}, format="json")
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()["results"][0]["status"], "match")
        self.assertEqual(len(first.json()["results"]), 1)
        self.assertGreater(Decimal(first.json()["credits_charged"]), 0)
        self.assertEqual(Decimal(again.json()["credits_charged"]), 0)
        checker.assert_called_once()

    def test_unreadable_site_is_unknown_and_free(self):
        with patch("apps.outbound.services.prospect_search.site_text", return_value=""):
            resp = self.client.post(self.check_url, {"checks": [CHECK], "domains": ["acme1.io"]}, format="json")
        self.assertEqual(resp.json()["results"][0]["status"], "unknown")
        self.assertEqual(Decimal(resp.json()["credits_charged"]), 0)

    def test_segment_icp_keeps_site_checks(self):
        resp = self.client.post(
            f"/api/v1/{self.workspace.id}/outbound/icps/",
            {"name": "Free trials", "filters": {"person_titles": ["VP Sales"], "site_checks": [CHECK]}},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual(resp.json()["filters"]["site_checks"], [CHECK])


@override_settings(CACHES=LOCMEM)
class SiteCheckGateTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.icp.filters = {**self.icp.filters, "site_checks": [CHECK]}
        self.icp.save(update_fields=["filters"])

    def answer(self, value):
        return [SiteCheckResult(check=CHECK, answer=value, evidence="")]

    def test_failed_check_skips_before_paying_for_unlock(self):
        unlocked = []

        def unlock(apollo_id, workspace_id=None):
            unlocked.append(apollo_id)

        with patch("apps.outbound.services.prospect_search.site_text", return_value="Book a demo"), \
                patch("apps.outbound.services.ai.check_site", return_value=self.answer("no")):
            self.run_tick([search_row(1, "acme1.io")], unlock=unlock)
        cl = CampaignLead.objects.get(apollo_person_id="ap1")
        self.assertEqual(cl.stage, CampaignLead.Stage.SKIPPED)
        self.assertIn("Website check failed", cl.error)
        self.assertEqual(unlocked, [])

    def test_passing_check_continues_to_enroll(self):
        with patch("apps.outbound.services.prospect_search.site_text", return_value="Start free trial"), \
                patch("apps.outbound.services.ai.check_site", return_value=self.answer("yes")):
            result = self.run_tick([search_row(1, "acme1.io")])
        self.assertEqual(result.enrolled, 1)
        self.assertEqual(CampaignLead.objects.get(apollo_person_id="ap1").preview["site_check"], "match")

    def test_row_without_domain_is_checked_after_unlock(self):
        row = search_row(1)
        row["organization"] = {"name": "Acme 1"}
        with patch("apps.outbound.services.prospect_search.site_text", return_value="Book a demo"), \
                patch("apps.outbound.services.ai.check_site", return_value=self.answer("unclear")):
            self.run_tick([row])
        cl = CampaignLead.objects.get(apollo_person_id="ap1")
        self.assertEqual(cl.stage, CampaignLead.Stage.SKIPPED)
        self.assertIn("unclear", cl.error)
        self.assertFalse(Lead.objects.filter(apollo_person_id="ap1").exists())
