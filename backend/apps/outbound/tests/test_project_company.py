"""Each website's project keeps its own company, even after another site runs."""

from rest_framework.test import APIClient

from apps.outbound.models import CompanyProfile
from apps.outbound.services import autopilot, autostart
from apps.outbound.tests.test_autostart import AutostartBase


class ProjectCompanyTests(AutostartBase):
    def setUp(self):
        super().setUp()
        self.add_mailbox()
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound/autostart/"

    def test_run_keeps_a_copy_of_its_company(self):
        job = self.run_job()
        self.assertTrue(job.company.get("company_name"))
        self.assertEqual(job.company["website_url"], CompanyProfile.objects.get(workspace=self.workspace).website_url)
        self.assertEqual(autostart.job_payload(job)["company"], job.company)

    def test_segments_write_from_their_own_company_after_another_site_runs(self):
        job = self.run_job()
        campaign = job.campaigns.first()
        # Another website takes over the workspace profile.
        CompanyProfile.objects.filter(workspace=self.workspace).update(
            company_name="Other Co", offering="Something else", website_url="https://other.io"
        )
        self.assertEqual(autopilot.campaign_profile(campaign)["company_name"], job.company["company_name"])
        self.assertNotEqual(autopilot.campaign_profile(campaign)["offering"], "Something else")

    def test_latest_job_for_a_site(self):
        first = self.run_job()
        second = self.run_job(website_url="https://www.another.io/about")
        self.assertEqual(self.api.get(self.base).json()["id"], str(second.id))
        self.assertEqual(self.api.get(self.base + "?site=seller.com").json()["id"], str(first.id))
        self.assertEqual(self.api.get(self.base + "?site=another.io").json()["id"], str(second.id))
        self.assertEqual(self.api.get(self.base + "?site=nowhere.io").content, b"null")

    def test_edit_a_projects_company(self):
        job = self.run_job()
        res = self.api.post(
            f"{self.base}{job.id}/company/",
            {"company_name": "Seller Inc", "offering": "Better pipeline", "value_props": ["Fast", " "]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        job.refresh_from_db()
        self.assertEqual(job.company["company_name"], "Seller Inc")
        self.assertEqual(job.company["value_props"], ["Fast"])
        self.assertEqual(autopilot.campaign_profile(job.campaigns.first())["offering"], "Better pipeline")
        # The workspace profile is left alone.
        self.assertNotEqual(CompanyProfile.objects.get(workspace=self.workspace).company_name, "Seller Inc")


class ProjectOverviewTests(AutostartBase):
    def setUp(self):
        super().setUp()
        self.add_mailbox()
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.url = f"/api/v1/{self.workspace.id}/outbound/project/"

    def test_overview_of_one_website(self):
        job = self.run_job()
        other = self.run_job(website_url="https://another.io")
        res = self.api.get(self.url + "?site=www.seller.com")
        self.assertEqual(res.status_code, 200, res.content)
        data = res.json()
        self.assertEqual({s["id"] for s in data["segments"]}, {str(c.id) for c in job.campaigns.all()})
        self.assertFalse({s["id"] for s in data["segments"]} & {str(c.id) for c in other.campaigns.all()})
        self.assertEqual(data["totals"]["segments"], job.campaigns.count())
        self.assertEqual(data["totals"]["found"], sum(s["found"] for s in data["segments"]))
        self.assertEqual(len(data["daily"]), 14)
        self.assertIsInstance(data["activity"], list)
        self.assertIsInstance(data["running"], list)

    def test_needs_a_site(self):
        self.assertEqual(self.api.get(self.url).status_code, 400)
        self.assertEqual(self.api.get(self.url + "?site=nowhere.io").json()["segments"], [])
