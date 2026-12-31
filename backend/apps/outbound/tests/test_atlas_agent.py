"""Atlas's daily strategy review: tools, guards, scheduling. OpenAI is scripted."""

from unittest.mock import patch

from apps.outbound.models import AgentEvent, AgentRun, AutopilotCampaign
from apps.outbound.services import atlas_agent
from apps.outbound.services.optimizer import SegmentStats
from apps.outbound.tests.agent_fakes import FakeClient, call, turn
from apps.outbound.tests.test_autopilot import AutopilotTestBase

CLIENT = "apps.outbound.services.ai._client"
STATS = "apps.outbound.services.optimizer.segment_stats"
Status = AutopilotCampaign.Status


def report(summary="Two segments are live; paused the weakest."):
    return call("finish", {"summary": summary, "observations": ["Agencies never replied."]})


class AtlasTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.campaign.status = Status.ACTIVE
        self.campaign.save(update_fields=["status"])
        self.other = AutopilotCampaign.objects.create(
            workspace=self.workspace, name="Agencies", icp=self.icp, status=Status.ACTIVE, created_by=self.user,
        )
        self.stats = {self.campaign.id: SegmentStats(sent=200, replies=6, positive=3, hot=1),
                      self.other.id: SegmentStats(sent=150, replies=0, positive=0, hot=0)}

    def review(self, *turns, stats=None):
        stats = stats or self.stats
        with patch(CLIENT, return_value=FakeClient(*turns)), \
                patch(STATS, side_effect=lambda c: stats.get(c.id, SegmentStats())):
            return atlas_agent.review(self.workspace)

    def test_reviews_and_pauses_a_segment_with_no_replies(self):
        out = self.review(
            turn(call("list_segments", {}, "c1")),
            turn(call("pause_segment", {"segment_id": str(self.other.id), "reason": "No replies after 150 emails"}, "c2")),
            turn(report()),
        )
        self.other.refresh_from_db()
        self.assertEqual(self.other.status, Status.PAUSED)
        self.assertEqual(self.other.pause_reason, "Paused by Atlas: No replies after 150 emails")
        self.assertEqual(out["actions"], ["Paused Agencies: No replies after 150 emails"])
        texts = list(AgentEvent.objects.filter(workspace=self.workspace, agent="atlas").values_list("text", flat=True))
        self.assertIn("Two segments are live; paused the weakest.", texts)
        run = AgentRun.objects.get(workspace=self.workspace, label=atlas_agent.LABEL)
        self.assertEqual([s["text"] for s in run.steps], ["Reviewing every segment's results", "Pausing Agencies"])

    def test_will_not_pause_a_learning_or_the_last_segment(self):
        young = {**self.stats, self.other.id: SegmentStats(sent=12)}
        tool = atlas_agent._Review(self.workspace, self.user)
        with patch(STATS, side_effect=lambda c: young[c.id]):
            msg = tool.pause_segment(atlas_agent.PauseSegment(segment_id=str(self.other.id), reason="x"))
        self.assertIn("only sent 12 emails", msg)

        self.campaign.status = Status.PAUSED
        self.campaign.save(update_fields=["status"])
        with patch(STATS, side_effect=lambda c: self.stats[c.id]):
            msg = tool.pause_segment(atlas_agent.PauseSegment(segment_id=str(self.other.id), reason="x"))
        self.assertIn("only live segment", msg)
        self.other.refresh_from_db()
        self.assertEqual(self.other.status, Status.ACTIVE)

    def test_each_change_only_once_per_review(self):
        third = AutopilotCampaign.objects.create(workspace=self.workspace, name="Third", icp=self.icp, status=Status.ACTIVE)
        stats = {**self.stats, third.id: SegmentStats(sent=150)}
        tool = atlas_agent._Review(self.workspace, self.user)
        with patch(STATS, side_effect=lambda c: stats[c.id]):
            tool.pause_segment(atlas_agent.PauseSegment(segment_id=str(self.other.id), reason="x"))
            msg = tool.pause_segment(atlas_agent.PauseSegment(segment_id=str(third.id), reason="y"))
        self.assertIn("already used pause_segment", msg)
        third.refresh_from_db()
        self.assertEqual(third.status, Status.ACTIVE)

    def test_never_resumes_a_segment_you_paused(self):
        self.other.status = Status.PAUSED
        self.other.pause_reason = "Paused by user."
        self.other.save()
        tool = atlas_agent._Review(self.workspace, self.user)
        msg = tool.resume_segment(atlas_agent.SegmentId(segment_id=str(self.other.id)))
        self.assertIn("paused by the user", msg)

    def test_adds_a_segment_in_review_first_mode_when_you_review_first(self):
        self.campaign.mode = AutopilotCampaign.Mode.REVIEW_FIRST
        self.campaign.save(update_fields=["mode"])
        tool = atlas_agent._Review(self.workspace, self.user)
        with patch("apps.outbound.services.agent_command._add_segment",
                   return_value={"ok": True, "label": "Added segment: Fintech CFOs"}) as add:
            msg = tool.add_segment(atlas_agent.AddSegment(description="Fintech CFOs in the UK", why="Two CFOs replied"))
        self.assertEqual(msg, "Added segment: Fintech CFOs")
        self.assertEqual(add.call_args.kwargs["mode"], AutopilotCampaign.Mode.REVIEW_FIRST)

    def test_adds_a_manual_segment_when_you_run_one_manually(self):
        self.campaign.mode = AutopilotCampaign.Mode.REVIEW_FIRST
        self.campaign.save(update_fields=["mode"])
        self.other.mode = AutopilotCampaign.Mode.MANUAL
        self.other.save(update_fields=["mode"])
        tool = atlas_agent._Review(self.workspace, self.user)
        with patch("apps.outbound.services.agent_command._add_segment",
                   return_value={"ok": True, "label": "Added segment: Fintech CFOs"}) as add:
            tool.add_segment(atlas_agent.AddSegment(description="Fintech CFOs in the UK", why="Two CFOs replied"))
        self.assertEqual(add.call_args.kwargs["mode"], AutopilotCampaign.Mode.MANUAL)

    def test_adds_an_autopilot_segment_when_everything_runs_on_autopilot(self):
        self.assertEqual(atlas_agent.new_segment_mode(self.workspace.id), AutopilotCampaign.Mode.AUTOPILOT)

    def test_never_pauses_or_rewrites_a_manual_segment(self):
        self.campaign.mode = AutopilotCampaign.Mode.MANUAL
        self.campaign.save(update_fields=["mode"])
        self.stats[self.campaign.id] = SegmentStats(sent=150, replies=0, positive=0)
        tool = atlas_agent._Review(self.workspace, self.user)
        with patch(STATS, side_effect=lambda c: self.stats[c.id]), \
                patch("apps.outbound.services.ai.write_sequence") as write:
            paused = tool.pause_segment(atlas_agent.PauseSegment(segment_id=str(self.campaign.id), reason="x"))
            rewritten = tool.rewrite_emails(atlas_agent.RewriteEmails(segment_id=str(self.campaign.id), angle="cost"))
        self.assertIn("manual segment", paused)
        self.assertIn("manual segment", rewritten)
        write.assert_not_called()
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, Status.ACTIVE)
        self.assertEqual(tool.done, set())

    def test_segment_list_shows_each_mode(self):
        self.other.mode = AutopilotCampaign.Mode.MANUAL
        self.other.save(update_fields=["mode"])
        tool = atlas_agent._Review(self.workspace, self.user)
        with patch(STATS, side_effect=lambda c: self.stats[c.id]):
            rows = {r["name"]: r["mode"] for r in tool.list_segments()["segments"]}
        self.assertEqual(rows["Agencies"], AutopilotCampaign.Mode.MANUAL)

    def test_add_respects_the_live_segment_cap(self):
        for i in range(atlas_agent.MAX_LIVE_SEGMENTS):
            AutopilotCampaign.objects.create(workspace=self.workspace, name=f"S{i}", icp=self.icp, status=Status.ACTIVE)
        tool = atlas_agent._Review(self.workspace, self.user)
        msg = tool.add_segment(atlas_agent.AddSegment(description="More", why="x"))
        self.assertIn("already 5 live segments", msg)

    def test_rewrite_needs_enough_sends_without_positive_replies(self):
        tool = atlas_agent._Review(self.workspace, self.user)
        with patch(STATS, side_effect=lambda c: self.stats[c.id]):
            msg = tool.rewrite_emails(atlas_agent.RewriteEmails(segment_id=str(self.campaign.id), angle="cost"))
        self.assertIn("without a positive reply", msg)

    def test_rewrite_replaces_the_shared_emails(self):
        from apps.outbound.services.ai import SequenceDraft, SequenceStepDraft

        self.stats[self.campaign.id] = SegmentStats(sent=150, replies=1, positive=0)
        draft = SequenceDraft(steps=[SequenceStepDraft(delay_days=0, subject=f"new {i}", body=f"Body {i}") for i in range(3)])
        tool = atlas_agent._Review(self.workspace, self.user)
        with patch(STATS, side_effect=lambda c: self.stats[c.id]), \
                patch("apps.outbound.services.ai.write_sequence", return_value=draft) as write:
            msg = tool.rewrite_emails(atlas_agent.RewriteEmails(segment_id=str(self.campaign.id), angle="Lead with speed to first meeting"))
        self.assertIn("Rewrote 3 emails", msg)
        self.assertEqual(write.call_args.args[1]["persona"]["angle"], "Lead with speed to first meeting")
        self.assertEqual(list(self.sequence.steps.order_by("step_order").values_list("subject", flat=True)), ["new 0", "new 1", "new 2"])

    def test_review_runs_once_a_day(self):
        self.assertTrue(atlas_agent.review_due(self.workspace.id))
        self.review(turn(report("Nothing to change.")))
        self.assertFalse(atlas_agent.review_due(self.workspace.id))

    def test_a_failed_review_is_retried_after_an_hour_not_a_day(self):
        from datetime import timedelta

        from django.utils import timezone

        run = AgentRun.objects.create(workspace=self.workspace, agent="atlas", label=atlas_agent.LABEL,
                                      status=AgentRun.Status.FAILED, result="AI service is busy, try again shortly.")
        self.assertFalse(atlas_agent.review_due(self.workspace.id))
        AgentRun.objects.filter(pk=run.pk).update(started_at=timezone.now() - timedelta(hours=2))
        self.assertTrue(atlas_agent.review_due(self.workspace.id))

        AgentRun.objects.filter(pk=run.pk).update(status=AgentRun.Status.DONE)
        self.assertFalse(atlas_agent.review_due(self.workspace.id))

    def test_tick_queues_the_review_in_the_background(self):
        from apps.outbound.services import autopilot

        with patch("apps.outbound.tasks.run_atlas_review.delay") as delay, \
                patch.object(autopilot, "run_campaign_locked", return_value=None):
            autopilot.run_active_campaigns()
        delay.assert_called_once_with(str(self.workspace.id))

    def test_no_review_without_a_live_segment(self):
        AutopilotCampaign.objects.filter(workspace=self.workspace).update(status=Status.PAUSED)
        self.assertIsNone(atlas_agent.review(self.workspace))
