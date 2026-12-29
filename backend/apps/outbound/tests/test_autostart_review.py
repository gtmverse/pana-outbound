"""Autostart with segment review: Atlas proposes, you pick, edit, chat and approve."""

from contextlib import ExitStack
from unittest.mock import patch

from rest_framework.test import APIClient

from apps.outbound.models import AutostartJob, CompanyProfile, ICP
from apps.outbound.services import autostart
from apps.outbound.services.ai import ApolloFilters, Persona, SegmentChat, SegmentRevision
from apps.outbound.tests.test_autostart import AutostartBase


class AutostartReviewTests(AutostartBase):
    def setUp(self):
        super().setUp()
        self.add_mailbox()
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound/autostart"

    def resume(self, job):
        """Run the job again, as the queued task does after approval."""
        with ExitStack() as stack:
            self.mocks(stack)
            autostart.run(job.id)
        job.refresh_from_db()
        return job

    def test_stops_for_review_before_finding_people(self):
        job = self.run_job(review=True)
        self.assertEqual((job.status, job.blocker), (AutostartJob.Status.WAITING, "review"))
        self.assertEqual(job.icps.count(), 3)
        self.assertFalse(job.campaigns.exists())
        steps = {s["key"]: s["status"] for s in job.steps}
        self.assertEqual((steps["segments"], steps["prospects"]), ("review", "pending"))
        payload = autostart.job_payload(job)["review"]
        self.assertEqual([s["name"] for s in payload["segments"]], ["Sales leaders", "RevOps", "Founders"])

    def test_approve_runs_only_the_chosen_segments(self):
        job = self.run_job(review=True)
        chosen = job.icps.get(name="Sales leaders")
        with self.captureOnCommitCallbacks(execute=False):
            res = self.api.post(
                f"{self.base}/{job.id}/approve/",
                {"icp_ids": [str(chosen.id)], "booking_url": "cal.com/seller/intro"},
                format="json",
            )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(CompanyProfile.objects.get(workspace=self.workspace).booking_url, "https://cal.com/seller/intro")
        job = self.resume(job)
        self.assertEqual(job.status, AutostartJob.Status.DONE, job.steps)
        self.assertEqual([c.icp_id for c in job.campaigns.all()], [chosen.id])
        # Approving again is refused.
        res = self.api.post(f"{self.base}/{job.id}/approve/", {"icp_ids": [str(chosen.id)]}, format="json")
        self.assertEqual(res.status_code, 409)

    def test_edited_segment_runs_with_your_edits(self):
        job = self.run_job(review=True)
        icp = job.icps.get(name="RevOps")
        res = self.api.patch(
            f"/api/v1/{self.workspace.id}/outbound/icps/{icp.id}/",
            {"name": "RevOps in the UK", "filters": {"person_titles": ["RevOps"], "person_locations": ["United Kingdom"]}},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        with self.captureOnCommitCallbacks(execute=False):
            autostart.approve(job, [icp.id])
        job = self.resume(job)
        campaign = job.campaigns.get()
        self.assertEqual(campaign.icp.name, "RevOps in the UK")
        self.assertEqual(campaign.icp.filters["person_locations"], ["United Kingdom"])

    def test_approve_needs_a_segment(self):
        job = self.run_job(review=True)
        res = self.api.post(f"{self.base}/{job.id}/approve/", {"icp_ids": []}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_chat_changes_adds_and_drops_segments(self):
        job = self.run_job(review=True)
        keep = job.icps.get(name="Sales leaders")

        def revise(profile, segments, history, message):
            self.assertEqual(len(segments), 3)
            return SegmentChat(
                reply="Narrowed sales leaders to the US and added agencies.",
                segments=[
                    SegmentRevision(id=str(keep.id), name="US sales leaders", description="d",
                                    filters=ApolloFilters(person_titles=["Head of Sales"], person_locations=["United States"]),
                                    persona=Persona(), fit_score=90),
                    SegmentRevision(name="Agency owners", description="d",
                                    filters=ApolloFilters(person_titles=["Founder"]), persona=Persona(), fit_score=70),
                ],
                booking_url="https://cal.com/seller",
            )

        with ExitStack() as stack:
            self.mocks(stack)
            stack.enter_context(patch("apps.outbound.services.ai.revise_segments", side_effect=revise))
            res = self.api.post(f"{self.base}/{job.id}/chat/", {"message": "US only, add agencies, drop the rest"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        data = res.json()
        self.assertIn("Narrowed", data["reply"])
        self.assertEqual(sorted(s["name"] for s in data["review"]["segments"]), ["Agency owners", "US sales leaders"])
        self.assertEqual(data["review"]["booking_url"], "https://cal.com/seller")
        self.assertEqual([m["role"] for m in data["review"]["chat"]], ["user", "atlas"])
        keep.refresh_from_db()
        self.assertEqual(keep.filters["person_locations"], ["United States"])
        self.assertTrue(ICP.objects.filter(workspace=self.workspace, name="Agency owners").exists())

    def test_without_review_it_runs_straight_through(self):
        job = self.run_job()
        self.assertEqual(job.status, AutostartJob.Status.DONE)
        self.assertEqual(job.campaigns.count(), 3)
