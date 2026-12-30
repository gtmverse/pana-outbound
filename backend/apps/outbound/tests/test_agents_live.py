"""Live agents view: run tracking, scheduler heartbeat, live payload, team pause."""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.outbound.models import AgentEvent, AgentRun, AgentSchedulerTick, AutopilotCampaign, CampaignLead
from apps.outbound.services import agent_events, agent_runs, agents_live
from apps.outbound.tests.test_autopilot import AutopilotTestBase, search_row
from apps.workspaces.models import Workspace


class TrackTests(TestCase):
    def setUp(self):
        self.ws = Workspace.objects.create(name="WS", slug="ws-runs")

    def test_track_runs_then_finishes(self):
        with agent_runs.track(self.ws.id, "scout", "Finding prospects", total=3) as run:
            live = AgentRun.objects.get(workspace=self.ws)
            self.assertEqual(live.status, "running")
            run.step("Checking Pat", done=1)
            run.finish("Found 3 prospects")
        live.refresh_from_db()
        self.assertEqual(live.status, "done")
        self.assertEqual(live.result, "Found 3 prospects")
        self.assertEqual(live.progress_done, 3)
        self.assertIsNotNone(live.finished_at)

    def test_track_marks_failed_and_reraises(self):
        with self.assertRaises(ValueError):
            with agent_runs.track(self.ws.id, "quill", "Writing openers"):
                raise ValueError("boom")
        self.assertEqual(AgentRun.objects.get(workspace=self.ws).status, "failed")

    def test_stale_running_runs_expire(self):
        run = agent_runs.start(self.ws.id, "relay", "Sending emails")
        AgentRun.objects.filter(pk=run.pk).update(started_at=timezone.now() - timedelta(minutes=30))
        self.assertEqual(agent_runs.expire_stale(self.ws.id), 1)
        self.assertEqual(AgentRun.objects.get(pk=run.pk).status, "failed")

    def test_tracking_errors_never_break_work(self):
        from unittest.mock import patch

        with patch("apps.outbound.models.AgentRun.objects.create", side_effect=RuntimeError("db down")):
            with agent_runs.track(self.ws.id, "scout", "Finding prospects") as run:
                run.step("x", done=1)
                run.finish("ok")

    def test_scheduler_tick_and_next_run(self):
        agent_runs.record_tick(30)
        state = agent_runs.scheduler_state()
        self.assertEqual(state["interval_seconds"], 30)
        self.assertEqual(state["next_tick_at"] - state["last_tick_at"], timedelta(seconds=30))
        AgentSchedulerTick.objects.filter(key="outbound").update(last_tick_at=timezone.now() - timedelta(seconds=95))
        self.assertGreater(agent_runs.scheduler_state()["next_tick_at"], timezone.now())


class LivePayloadTests(AutopilotTestBase):
    def client_for(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client

    def url(self, path="live"):
        return f"/api/v1/{self.workspace.id}/outbound/agents/{path}/"

    def test_payload_shape_and_running_agent(self):
        agent_runs.record_tick(30)
        agent_runs.start(self.workspace.id, "scout", "Finding prospects", detail='for "Camp"', total=5)
        CampaignLead.objects.create(campaign=self.campaign, apollo_person_id="p1", stage=CampaignLead.Stage.VERIFIED)
        res = self.client_for().get(self.url())
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual([a["id"] for a in data["agents"]], ["atlas", "scout", "quill", "relay", "echo"])
        agents = {a["id"]: a for a in data["agents"]}
        self.assertEqual(agents["scout"]["status"], "running")
        self.assertEqual(agents["scout"]["current"]["progress"], {"done": 0, "total": 5})
        self.assertEqual(agents["quill"]["queue"][0], {"key": "to_write", "label": "Prospects to write to", "count": 1})
        self.assertEqual(agents["relay"]["capacity"], {"used": 0, "limit": 30})
        self.assertIsNone(agents["echo"]["next_run_at"])
        self.assertIsNotNone(agents["atlas"]["next_run_at"])
        self.assertEqual(data["summary"]["working"], 1)
        self.assertEqual(data["scheduler"]["interval_seconds"], 30)

    def test_mailbox_blocker_blocks_relay(self):
        self.mailbox.status = "disconnected"
        self.mailbox.save(update_fields=["status"])
        agents = {a["id"]: a for a in agents_live.build(self.workspace.id)["agents"]}
        self.assertEqual(agents["relay"]["status"], "blocked")
        self.assertIn("mailbox", agents["relay"]["note"])

    def test_handoffs_from_events(self):
        agent_events.log(self.workspace.id, "scout", "found_prospect", "Found Pat")
        agent_events.log(self.workspace.id, "echo", "drafted_reply", "Drafted a reply to Pat")
        handoffs = agents_live.build(self.workspace.id)["handoffs"]
        pairs = [(h["from"], h["to"]) for h in handoffs]
        self.assertIn(("scout", "quill"), pairs)
        self.assertIn(("echo", "you"), pairs)

    def test_team_pause_round_trip(self):
        res = self.client_for().post(self.url("pause"), {"paused": True}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["paused"])
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.PAUSED)
        self.assertEqual(self.campaign.pause_reason, agents_live.TEAM_PAUSE_REASON)
        atlas = res.json()["agents"][0]
        self.assertEqual(atlas["status"], "waiting")

        res = self.client_for().post(self.url("pause"), {"paused": False}, format="json")
        self.assertFalse(res.json()["paused"])
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.ACTIVE)

    def _other_campaign(self, **fields):
        return AutopilotCampaign.objects.create(
            workspace=self.workspace, name="Other", icp=self.icp, created_by=self.user, **fields
        )

    def test_resume_leaves_other_pauses_alone(self):
        """With a team pause in place, resume undoes only the team pause."""
        self.campaign.status = AutopilotCampaign.Status.PAUSED
        self.campaign.pause_reason = "Paused by user."
        self.campaign.save()
        self._other_campaign(status=AutopilotCampaign.Status.PAUSED, pause_reason=agents_live.TEAM_PAUSE_REASON)
        self.client_for().post(self.url("pause"), {"paused": False}, format="json")
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.PAUSED)

    def test_segments_paused_one_by_one_show_as_team_paused(self):
        self.campaign.status = AutopilotCampaign.Status.PAUSED
        self.campaign.pause_reason = "Paused by user."
        self.campaign.save()
        self.assertTrue(agents_live.build(self.workspace.id)["paused"])
        res = self.client_for().post(self.url("pause"), {"paused": False}, format="json")
        self.assertFalse(res.json()["paused"])
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.ACTIVE)

    def test_team_pause_covers_drafts(self):
        """Drafts draft sample emails (paid), so the team pause stops them too."""
        draft = self._other_campaign(
            status=AutopilotCampaign.Status.DRAFT, pause_reason="Connect a mailbox to start sending.",
            auto_created=True,
        )
        res = self.client_for().post(self.url("pause"), {"paused": True}, format="json")
        self.assertTrue(res.json()["paused"])
        draft.refresh_from_db()
        self.assertEqual(draft.status, AutopilotCampaign.Status.PAUSED)

        self.client_for().post(self.url("pause"), {"paused": False}, format="json")
        draft.refresh_from_db()
        self.assertEqual(draft.status, AutopilotCampaign.Status.DRAFT)  # no mailbox: back to waiting

    def test_bad_pause_body(self):
        res = self.client_for().post(self.url("pause"), {"paused": "yes"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_tick_records_runs_for_scout_and_quill(self):
        self.run_tick([search_row(1)])
        agents = set(AgentRun.objects.filter(workspace=self.workspace).values_list("agent", flat=True))
        self.assertTrue({"scout", "quill"} <= agents)
        scout = AgentRun.objects.filter(workspace=self.workspace, agent="scout").first()
        self.assertEqual(scout.status, "done")
        self.assertIn("Found 1 prospect", scout.result)

    def test_isolation(self):
        other = Workspace.objects.create(name="Other", slug="ws-other-live")
        agent_runs.start(other.id, "scout", "Finding prospects")
        agent_events.log(other.id, "scout", "found_prospect", "x")
        data = agents_live.build(self.workspace.id)
        self.assertIsNone(data["agents"][1]["current"])
        self.assertFalse(any(h["text"] == "x" for h in data["handoffs"]))


class TeamPauseLogTests(AutopilotTestBase):
    def test_team_pause_shows_in_each_segments_log(self):
        AutopilotCampaign.objects.filter(pk=self.campaign.pk).update(status=AutopilotCampaign.Status.ACTIVE)
        agents_live.set_team_paused(self.workspace.id, True)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.PAUSED)
        ev = AgentEvent.objects.filter(campaign=self.campaign, kind="segment_paused").get()
        self.assertIn("paused the whole team", ev.text)
