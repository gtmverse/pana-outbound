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

    def test_queued_autostart_shows_atlas_working(self):
        from unittest.mock import patch

        from apps.outbound.services import autostart

        AgentRun.objects.create(
            workspace=self.ws, agent="atlas", label="Learning what you sell", status="failed",
            result="AI is not configured. Set OPENAI_API_KEY.", finished_at=timezone.now(),
        )
        with patch("apps.outbound.services.autostart.dispatch"):
            job = autostart.start(self.ws, website_url="https://seller.com")
        atlas = agents_live.build(self.ws.id)["agents"][0]
        self.assertEqual(atlas["status"], "running")
        self.assertEqual(atlas["current"]["label"], "Learning what you sell")
        self.assertEqual(atlas["current"]["detail"], "Starting")

        # The worker picking it up moves the same run on, instead of opening another.
        autostart._set_step(job, "learn", "running", "Reading your website")
        running = AgentRun.objects.filter(workspace=self.ws, agent="atlas", status="running")
        self.assertEqual(running.count(), 1)
        self.assertEqual(running.get().detail, "Reading your website")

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

    def test_resume_leaves_other_pauses_alone(self):
        self.campaign.status = AutopilotCampaign.Status.PAUSED
        self.campaign.pause_reason = "Paused by user."
        self.campaign.save()
        self.client_for().post(self.url("pause"), {"paused": False}, format="json")
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.PAUSED)

    def test_pause_works_with_no_live_segment(self):
        # Setup still running: nothing is live yet, so the pause must still stick.
        self.campaign.status = AutopilotCampaign.Status.DRAFT
        self.campaign.save(update_fields=["status"])
        res = self.client_for().post(self.url("pause"), {"paused": True}, format="json")
        self.assertTrue(res.json()["paused"])
        self.assertEqual(res.json()["agents"][0]["status"], "waiting")
        self.assertTrue(agents_live.build(self.workspace.id)["paused"])

        res = self.client_for().post(self.url("pause"), {"paused": False}, format="json")
        self.assertFalse(res.json()["paused"])

    def test_paused_team_holds_setup_and_resume_continues_it(self):
        from unittest.mock import patch

        from apps.outbound.models import AutostartJob
        from apps.outbound.services import autostart

        self.client_for().post(self.url("pause"), {"paused": True}, format="json")
        job = AutostartJob.objects.create(
            workspace=self.workspace, website_url="https://seller.com", steps=autostart.initial_steps()
        )
        with patch("apps.outbound.services.autostart._learn") as learn:
            autostart.run(job.id)
        learn.assert_not_called()
        job.refresh_from_db()
        self.assertEqual(job.status, AutostartJob.Status.WAITING)
        self.assertEqual(job.blocker, AutostartJob.Blocker.PAUSED)
        self.assertEqual(job.steps[0]["status"], "blocked")
        # A team pause is not a problem to fix: no blocker card in For you.
        from apps.outbound.services import overview

        data = overview.build_overview(self.workspace.id)
        self.assertEqual(data["blocker"], "")
        self.assertTrue(data["team_paused"])

        with patch("apps.outbound.services.autostart.dispatch") as dispatch:
            self.client_for().post(self.url("pause"), {"paused": False}, format="json")
        dispatch.assert_called_once()
        job.refresh_from_db()
        self.assertEqual(job.status, AutostartJob.Status.RUNNING)

    def test_nothing_goes_live_on_its_own_while_paused(self):
        from apps.outbound.services import autostart

        self.client_for().post(self.url("pause"), {"paused": True}, format="json")
        self.campaign.refresh_from_db()
        self.campaign.status = AutopilotCampaign.Status.DRAFT
        self.campaign.pause_reason = ""
        self.campaign.save(update_fields=["status", "pause_reason"])
        autostart._activate(self.campaign)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.PAUSED)
        self.assertEqual(self.campaign.pause_reason, agents_live.TEAM_PAUSE_REASON)

        self.client_for().post(self.url("pause"), {"paused": False}, format="json")
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.ACTIVE)

    def test_single_segment_resume_refused_while_paused(self):
        self.client_for().post(self.url("pause"), {"paused": True}, format="json")
        res = self.client_for().post(f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}/resume/")
        self.assertEqual(res.status_code, 409)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.PAUSED)

    def test_stalled_job_offers_start_over_and_old_run_stops(self):
        from datetime import timedelta
        from unittest.mock import patch

        from apps.outbound.models import AutostartJob
        from apps.outbound.services import autostart

        job = AutostartJob.objects.create(
            workspace=self.workspace, website_url="https://seller.com", steps=autostart.initial_steps()
        )
        self.assertFalse(autostart.job_payload(job)["stalled"])  # just started
        AutostartJob.objects.filter(pk=job.pk).update(started_at=timezone.now() - timedelta(minutes=15))
        job.refresh_from_db()
        self.assertTrue(autostart.job_payload(job)["stalled"])
        # An agent at work means it is still going.
        run = agent_runs.start(self.workspace.id, "scout", "Finding prospects")
        self.assertFalse(autostart.job_payload(job)["stalled"])
        agent_runs.close(run)

        # Start over: the old job is marked failed; a late run of it does nothing.
        with patch("apps.outbound.services.autostart.dispatch"), \
                patch("apps.outbound.api.views.block_reason", return_value=""):
            res = self.client_for().post(
                f"/api/v1/{self.workspace.id}/outbound/autostart/", {"restart": True}, format="json"
            )
        self.assertEqual(res.status_code, 202, res.content)
        job.refresh_from_db()
        self.assertEqual(job.status, AutostartJob.Status.FAILED)
        with patch("apps.outbound.services.autostart._learn") as learn:
            autostart.run(job.id)
        learn.assert_not_called()
        job.refresh_from_db()
        self.assertEqual(job.status, AutostartJob.Status.FAILED)

    def test_failed_setup_says_what_went_wrong(self):
        from unittest.mock import patch

        from apps.outbound.models import AutostartJob
        from apps.outbound.services import autostart
        from apps.outbound.services.apollo_sourcing import ApolloUnavailable

        self.assertEqual(
            autostart.describe_error(ApolloUnavailable("x", status=401), "prospects"),
            "Apollo rejected the API key (status 401). Check APOLLO_API_KEY on the API and worker services.",
        )
        self.assertIn(
            "FERNET_KEY", autostart.describe_error(ValueError("Fernet key must be 32 url-safe base64-encoded bytes."), "prospects")
        )
        msg = autostart.describe_error(RuntimeError("cannot reach postgres://app:hunter2@db/x"), "prospects")
        self.assertEqual(msg, "Finding the right people failed: RuntimeError: cannot reach postgres://***@db/x")

        job = AutostartJob.objects.create(
            workspace=self.workspace, website_url="https://seller.com", steps=autostart.initial_steps()
        )
        with patch("apps.outbound.services.autostart._learn", side_effect=RuntimeError("boom")):
            autostart.run(job.id)
        job.refresh_from_db()
        self.assertEqual(job.status, AutostartJob.Status.FAILED)
        self.assertEqual(job.error, "Learning what you sell failed: RuntimeError: boom")
        self.assertEqual(job.steps[0]["detail"], "Learning what you sell failed: RuntimeError: boom")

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
