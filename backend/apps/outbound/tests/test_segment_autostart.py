"""A people-search segment runs on autopilot straight away, like autostart's own
segments: no mailbox or budget step, and connecting a mailbox later starts it."""

from contextlib import ExitStack
from unittest.mock import patch

from rest_framework.test import APIClient

from apps.outbound.models import AutopilotCampaign, ICP
from apps.outbound.services import autopilot
from apps.outbound.tests.test_autostart import AutostartBase

Status = AutopilotCampaign.Status


class SegmentAutostartTests(AutostartBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound"
        self.icp = ICP.objects.create(
            workspace=self.workspace, name="Heads of Sales", source=ICP.Source.USER,
            filters={"person_titles": ["Head of Sales"]},
        )

    def launch(self, execute=False):
        with ExitStack() as stack:
            self.mocks(stack)
            delay = stack.enter_context(patch("apps.outbound.tasks.run_autopilot_campaign.delay"))
            with self.captureOnCommitCallbacks(execute=execute):
                resp = self.client.post(f"{self.base}/icps/{self.icp.id}/autostart/", {}, format="json")
        return resp, delay

    def test_without_mailbox_waits_and_connecting_one_starts_it(self):
        resp, delay = self.launch(execute=True)
        self.assertEqual(resp.status_code, 201, resp.content)
        campaign = AutopilotCampaign.objects.get(pk=resp.json()["id"])
        self.assertTrue(campaign.auto_created)
        self.assertEqual(campaign.mode, AutopilotCampaign.Mode.AUTOPILOT)
        self.assertEqual(campaign.status, Status.DRAFT)
        self.assertEqual(campaign.pause_reason, "Connect a mailbox to start sending.")
        # First pass runs anyway so the segment shows prospects.
        delay.assert_called_once_with(str(campaign.id), force=True)

        with patch("apps.outbound.tasks.run_autopilot_campaign.delay"):
            with self.captureOnCommitCallbacks(execute=True):
                mailbox = self.add_mailbox()
        campaign.refresh_from_db()
        self.assertEqual(campaign.status, Status.ACTIVE)
        self.assertIn(mailbox, campaign.mailboxes.all())

    def test_with_mailbox_goes_live(self):
        mailbox = self.add_mailbox()
        resp, _ = self.launch()
        campaign = AutopilotCampaign.objects.get(pk=resp.json()["id"])
        self.assertEqual(campaign.status, Status.ACTIVE)
        self.assertIn(mailbox, campaign.mailboxes.all())

    def test_without_credits_pauses_for_credits(self):
        self.add_mailbox()
        self.set_balance("0")
        with patch("apps.outbound.services.credits.reserve"), patch("apps.outbound.services.credits.confirm"):
            resp, _ = self.launch()
        campaign = AutopilotCampaign.objects.get(pk=resp.json()["id"])
        self.assertEqual(campaign.status, Status.PAUSED)
        self.assertEqual(campaign.pause_reason, autopilot.PAUSE_OUT_OF_CREDITS)

    def test_launching_twice_returns_the_same_campaign(self):
        first, _ = self.launch()
        second, _ = self.launch()
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(AutopilotCampaign.objects.filter(icp=self.icp).count(), 1)
