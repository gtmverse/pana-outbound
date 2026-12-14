"""Team activity log: events emitted by signals, and the paginated API."""

import base64
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.outbound.models import AgentEvent, AutopilotCampaign, CampaignLead, ICP
from apps.outbound.services import agent_events
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class AgentEventSignalTests(TestCase):
    def setUp(self):
        self.ws = Workspace.objects.create(name="WS", slug="ws-events")
        self.icp = ICP.objects.create(workspace=self.ws, name="SaaS sales", description="d", filters={}, fit_score=90)
        self.campaign = AutopilotCampaign.objects.create(
            workspace=self.ws, icp=self.icp, name="SaaS sales", status=AutopilotCampaign.Status.ACTIVE
        )

    def kinds(self):
        return list(AgentEvent.objects.filter(workspace=self.ws).values_list("kind", flat=True))

    def test_campaign_created_is_logged_once(self):
        self.assertEqual(self.kinds().count("segment_created"), 1)
        event = AgentEvent.objects.get(workspace=self.ws, kind="segment_created")
        self.assertEqual(event.agent, "atlas")
        self.assertIn("90% fit", event.text)
        self.campaign.save()
        self.assertEqual(self.kinds().count("segment_created"), 1)

    def test_pause_and_resume_transitions(self):
        self.campaign.status = AutopilotCampaign.Status.PAUSED
        self.campaign.pause_reason = "Paused by optimizer: no replies after 150 emails."
        self.campaign.save()
        self.campaign.save()  # no transition, no new event
        paused = AgentEvent.objects.filter(workspace=self.ws, kind="segment_paused")
        self.assertEqual(paused.count(), 1)
        self.assertEqual(paused.first().text, 'Paused "SaaS sales": no replies after 150 emails')
        self.campaign.status = AutopilotCampaign.Status.ACTIVE
        self.campaign.save()
        self.assertEqual(self.kinds().count("segment_resumed"), 1)

    def test_scaling_and_capacity(self):
        self.campaign.performance = AutopilotCampaign.Performance.SCALING
        self.campaign.capacity_weight = 2
        self.campaign.save()
        self.assertEqual(self.kinds().count("segment_scaling"), 1)
        self.assertEqual(self.kinds().count("capacity_shifted"), 0)
        self.campaign.performance = AutopilotCampaign.Performance.UNDERPERFORMING
        self.campaign.capacity_weight = "0.25"
        self.campaign.save()
        shifted = AgentEvent.objects.get(workspace=self.ws, kind="capacity_shifted")
        self.assertIn("away from", shifted.text)

    def _lead(self):
        from apps.leads.models import Lead, Person

        person = Person.objects.create(primary_email="lena@novastone.io", full_name="Lena Fox")
        return Lead.objects.create(
            workspace=self.ws, person=person, email="lena@novastone.io", first_name="Lena",
            company="Novastone", job_title="Head of SEO", source="autopilot",
        )

    def test_prospect_lifecycle_no_duplicates(self):
        cl = CampaignLead.objects.create(
            campaign=self.campaign, apollo_person_id="p1",
            preview={"first_name": "Lena", "title": "Head of SEO", "company": "Novastone"},
        )
        # Spotted in search but not unlocked yet: no "Found" event.
        self.assertNotIn("found_prospect", self.kinds())
        cl.lead = self._lead()
        cl.stage = CampaignLead.Stage.VERIFIED
        cl.save()
        found = AgentEvent.objects.get(workspace=self.ws, kind="found_prospect")
        self.assertEqual(found.agent, "scout")
        self.assertEqual(found.text, 'Found Lena (Head of SEO, Novastone) for "SaaS sales"')
        cl.stage = CampaignLead.Stage.DRAFTED
        cl.save()
        cl.save()
        cl.stage = CampaignLead.Stage.ENROLLED
        cl.enrolled_at = timezone.now()
        cl.save()
        cl.save()
        kinds = self.kinds()
        self.assertEqual(kinds.count("found_prospect"), 1)
        self.assertEqual(kinds.count("wrote_email"), 1)
        self.assertEqual(kinds.count("queued_email"), 1)

    def test_locked_then_found_once_unlocked(self):
        cl = CampaignLead.objects.create(
            campaign=self.campaign, apollo_person_id="p2",
            preview={"first_name": "Don", "title": "CEO", "company": "Translational Software"},
        )
        cl.stage = CampaignLead.Stage.LOCKED
        cl.save()
        cl.save()
        locked = AgentEvent.objects.get(workspace=self.ws, kind="locked_prospect")
        self.assertEqual(
            locked.text,
            'Don (CEO, Translational Software) is locked for "SaaS sales": waiting for Apollo to unlock',
        )
        self.assertNotIn("found_prospect", self.kinds())
        cl.lead = self._lead()
        cl.stage = CampaignLead.Stage.VERIFIED
        cl.save()
        self.assertEqual(self.kinds().count("found_prospect"), 1)
        self.assertEqual(self.kinds().count("locked_prospect"), 1)

    def test_log_never_raises(self):
        self.assertIsNone(agent_events.log("not-a-uuid", "atlas", "x", "y"))


class ActivityApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="owner@test.com", password="secret123")
        self.ws = Workspace.objects.create(name="WS", slug="ws-activity")
        WorkspaceMembership.objects.create(workspace=self.ws, user=self.user, role="admin", is_active=True)
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.url = f"/api/v1/{self.ws.id}/outbound/activity/"
        base = timezone.now()
        # 23 events; three share a timestamp to exercise the id tie-break.
        for i in range(20):
            agent_events.log(self.ws.id, "relay", "emailed", f"Emailed #{i}", at=base - timedelta(minutes=i))
        for i in range(3):
            agent_events.log(self.ws.id, "scout", "found_prospect", f"Found tie #{i}", at=base - timedelta(minutes=5))
        other = Workspace.objects.create(name="Other", slug="ws-activity-other")
        agent_events.log(other.id, "atlas", "segment_created", "Other workspace")

    def test_cursor_walk_returns_everything_once_in_order(self):
        seen, cursor, pages = [], None, 0
        while True:
            params = {"limit": 7}
            if cursor:
                params["cursor"] = cursor
            resp = self.client.get(self.url, params)
            self.assertEqual(resp.status_code, 200, resp.content)
            body = resp.json()
            seen.extend(body["results"])
            pages += 1
            cursor = body["next"]
            if not cursor:
                break
        self.assertEqual(pages, 4)
        self.assertEqual(len(seen), 23)
        self.assertEqual(len({e["id"] for e in seen}), 23)
        keys = [(e["at"], e["id"]) for e in seen]
        self.assertEqual(keys, sorted(keys, reverse=True))
        self.assertNotIn("Other workspace", [e["text"] for e in seen])
        self.assertEqual(
            set(seen[0]), {"id", "at", "agent", "kind", "text", "campaign_id", "lead_id"}
        )

    def test_default_limit_and_cap(self):
        self.assertEqual(len(self.client.get(self.url).json()["results"]), 15)
        self.assertEqual(len(self.client.get(self.url, {"limit": 500}).json()["results"]), 23)

    def test_bad_cursor_is_400(self):
        for bad in ("garbage", base64.urlsafe_b64encode(b"nope").decode(), base64.urlsafe_b64encode(b"2026-01-01|x").decode()):
            resp = self.client.get(self.url, {"cursor": bad})
            self.assertEqual(resp.status_code, 400, bad)

    def test_other_workspace_forbidden(self):
        other = Workspace.objects.create(name="Nope", slug="ws-activity-nope")
        resp = self.client.get(f"/api/v1/{other.id}/outbound/activity/")
        self.assertIn(resp.status_code, (403, 404))

    def test_overview_uses_event_log(self):
        resp = self.client.get(f"/api/v1/{self.ws.id}/outbound/overview/")
        self.assertEqual(resp.status_code, 200, resp.content)
        activity = resp.json()["activity"]
        self.assertEqual(len(activity), 15)
        self.assertEqual(activity[0]["agent"], "relay")
        self.assertIn("kind", activity[0])
