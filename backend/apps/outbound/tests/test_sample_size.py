"""People to find before a mailbox: you set the number (0 = the whole segment)."""

from contextlib import ExitStack
from unittest.mock import patch

from rest_framework.test import APIClient

from apps.outbound.models import AutopilotCampaign, CampaignLead
from apps.outbound.services import autopilot, autostart
from apps.outbound.tests.test_autostart import AutostartBase


class SampleSizeTests(AutostartBase):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound"

    def approve(self, job, **data):
        icp = job.icps.order_by("-fit_score").first()
        with self.captureOnCommitCallbacks(execute=False):
            return self.api.post(
                f"{self.base}/autostart/{job.id}/approve/", {"icp_ids": [str(icp.id)], **data}, format="json"
            )

    def resume(self, job):
        with ExitStack() as stack:
            self.mocks(stack)
            autostart.run(job.id)
        job.refresh_from_db()
        return job

    def drafted(self, campaign):
        return campaign.campaign_leads.filter(stage=CampaignLead.Stage.DRAFTED).count()

    def test_review_reports_the_default_and_cost(self):
        job = self.run_job(review=True)
        review = autostart.job_payload(job)["review"]
        self.assertEqual(review["sample_size"], 10)
        self.assertFalse(review["has_mailbox"])
        self.assertGreater(review["cost_per_lead"], 0)

    def test_approved_number_caps_the_people_found_without_a_mailbox(self):
        job = self.run_job(review=True)
        res = self.approve(job, sample_size=1)
        self.assertEqual(res.status_code, 200, res.content)
        job = self.resume(job)
        campaign = job.campaigns.get()
        self.assertEqual(campaign.status, AutopilotCampaign.Status.DRAFT)
        self.assertEqual(campaign.sample_size, 1)
        self.assertEqual(self.drafted(campaign), 1)  # the fake search offers 2
        self.assertFalse(autopilot.filling_sample(campaign))

    def test_all_keeps_filling_on_the_schedule(self):
        job = self.run_job(review=True)
        self.approve(job, sample_size=0)
        job = self.resume(job)
        campaign = job.campaigns.get()
        self.assertEqual(self.drafted(campaign), 2)
        # The segment has more people: the scheduled run picks the draft up again.
        campaign.icp.is_exhausted = False
        campaign.icp.apollo_next_page = 1
        campaign.icp.save(update_fields=["is_exhausted", "apollo_next_page"])
        self.assertTrue(autopilot.filling_sample(campaign))
        with ExitStack() as stack:
            self.mocks(stack)
            autopilot.run_active_campaigns()
        self.assertEqual(self.drafted(campaign), 4)

    def test_bad_number_is_refused(self):
        job = self.run_job(review=True)
        res = self.approve(job, sample_size=-3)
        self.assertEqual(res.status_code, 400)
        res = self.approve(job, sample_size="lots")
        self.assertEqual(res.status_code, 400)

    def test_raising_the_number_on_a_segment_finds_more_now(self):
        job = self.run_job(review=True)
        self.approve(job, sample_size=1)
        campaign = self.resume(job).campaigns.get()
        campaign.icp.is_exhausted = False
        campaign.icp.save(update_fields=["is_exhausted"])
        with patch("apps.outbound.tasks.run_autopilot_campaign.delay") as delay, self.captureOnCommitCallbacks(execute=True):
            res = self.api.patch(f"{self.base}/campaigns/{campaign.id}/", {"sample_size": 50}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["sample_size"], 50)
        delay.assert_called_once_with(str(campaign.id), force=True)
