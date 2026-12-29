"""Running autostart on a site you already ran: Atlas sees what you run and proposes new segments."""

from contextlib import ExitStack
from unittest.mock import patch

from apps.outbound.models import AutostartJob, CampaignLead, ICP
from apps.outbound.services import autostart, sandbox, segment_history
from apps.outbound.tests.test_autostart import ANALYSIS, AutostartBase, icp_draft


class SegmentHistoryTests(AutostartBase):
    def setUp(self):
        super().setUp()
        self.add_mailbox()

    def rerun(self, analysis):
        with ExitStack() as stack:
            self.mocks(stack)
            mock = stack.enter_context(patch("apps.outbound.services.ai.analyze_company", return_value=analysis))
            with self.captureOnCommitCallbacks(execute=False):
                job = autostart.start(self.workspace, user=self.user, website_url="https://seller.com")
            autostart.run(job.id)
        job.refresh_from_db()
        return job, mock

    def test_same_site_again_does_not_duplicate_segments(self):
        first = self.run_job()
        self.assertEqual(first.status, AutostartJob.Status.DONE, first.steps)
        self.assertEqual(first.campaigns.count(), 3)

        job, _ = self.rerun(ANALYSIS)  # Atlas proposes the very same three

        self.assertEqual(job.status, AutostartJob.Status.FAILED)
        self.assertIn("already run", job.error)
        self.assertEqual(ICP.objects.filter(workspace=self.workspace, name="RevOps").count(), 1)
        self.assertEqual(sum(1 for _ in ICP.objects.filter(workspace=self.workspace)), 3)

    def test_atlas_sees_past_results_and_only_new_segments_run(self):
        self.run_job()
        lead = CampaignLead.objects.filter(campaign__icp__name="Sales leaders").first()
        lead.stage = CampaignLead.Stage.INTERESTED
        lead.save(update_fields=["stage"])

        mixed = ANALYSIS.model_copy(update={"icps": [
            icp_draft("Sales leaders", 90),  # a repeat by name
            icp_draft("Heads of revenue", 80, "RevOps"),  # same buyer as "RevOps": a repeat
            icp_draft("Sales leaders in the UK", 75, "VP Sales"),
        ]})
        job, mock = self.rerun(mixed)

        past = mock.call_args.kwargs["past"]
        by_name = {p.name: p for p in past}
        self.assertEqual(set(by_name), {"RevOps", "Sales leaders", "Founders"})
        self.assertEqual(by_name["Sales leaders"].positive, 1)
        self.assertTrue(by_name["Sales leaders"].replied_companies)
        self.assertIn("1 interested", segment_history.describe(past))

        self.assertEqual(job.status, AutostartJob.Status.DONE, job.steps)
        self.assertEqual([c.icp.name for c in job.campaigns.all()], ["Sales leaders in the UK"])
        steps = {s["key"]: s for s in job.steps}
        self.assertIn("1 new segment", steps["segments"]["detail"])

    def test_review_says_how_it_differs(self):
        self.run_job()
        new = ANALYSIS.model_copy(update={"icps": [icp_draft("Agency owners", 70, "Owner")]})
        with ExitStack() as stack:
            self.mocks(stack)
            stack.enter_context(patch("apps.outbound.services.ai.analyze_company", return_value=new))
            with self.captureOnCommitCallbacks(execute=False):
                job = autostart.start(self.workspace, user=self.user, website_url="https://seller.com", review=True)
            autostart.run(job.id)
        job.refresh_from_db()
        self.assertEqual(job.blocker, "review")
        self.assertEqual([i.name for i in job.icps.all()], ["Agency owners"])
        detail = {s["key"]: s for s in job.steps}["segments"]["detail"]
        self.assertIn("different from the 3 you already run", detail)

    def test_sandbox_moves_on_to_new_segments(self):
        taken = [segment_history.PastSegment(name=s[0], description="", filters={}) for s in sandbox.SEGMENTS]
        drafts = sandbox._new_segments(taken, "seller.com")
        self.assertEqual(len(drafts), 5)
        self.assertTrue(all(d.name.endswith("in United Kingdom") for d in drafts[:3]))
        self.assertTrue(drafts[3].name.endswith("in Canada"))
        self.assertEqual(drafts[0].filters.organization_locations, ["United Kingdom"])
