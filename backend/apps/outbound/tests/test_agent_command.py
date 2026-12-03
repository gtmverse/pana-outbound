"""'Tell your agent' command endpoint. The AI and campaign runner are mocked."""

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing.models import WorkspaceCreditBalance
from apps.email_campaigns.models import MailboxConnection
from apps.outbound.models import AutopilotCampaign, CompanyProfile, ICP
from apps.outbound.services.ai import AgentPlan, CommandAction
from apps.outbound.tests.test_autostart import SEQUENCE, icp_draft
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(PRODUCT_CREDITS_PRIMARY=True, OUTBOUND_FAKE_AI=False)
class AgentCommandTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="owner@test.com", password="secret123")
        self.ws = Workspace.objects.create(name="WS", slug="ws-command")
        WorkspaceMembership.objects.create(workspace=self.ws, user=self.user, role="admin", is_active=True)
        WorkspaceCreditBalance.objects.update_or_create(workspace=self.ws, defaults={"balance": Decimal("100")})
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.url = f"/api/v1/{self.ws.id}/outbound/agent/command/"

    def plan(self, *actions, reply="Done."):
        return patch(
            "apps.outbound.services.ai.interpret_command",
            return_value=AgentPlan(reply=reply, actions=list(actions)),
        )

    def make_campaign(self, workspace, status=AutopilotCampaign.Status.ACTIVE):
        icp = ICP.objects.create(workspace=workspace, name="Seg", description="d", filters={})
        return AutopilotCampaign.objects.create(workspace=workspace, icp=icp, name="Seg", status=status)

    def test_empty_text_is_rejected(self):
        resp = self.client.post(self.url, {"text": "  "}, format="json")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("error", resp.json())

    def test_question_returns_reply_and_charges_one_credit(self):
        with self.plan(CommandAction(type="none"), reply="I've sent 0 emails so far."):
            resp = self.client.post(self.url, {"text": "how is it going?"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["reply"], "I've sent 0 emails so far.")
        self.assertEqual(resp.json()["actions"], [])
        balance = WorkspaceCreditBalance.objects.get(workspace=self.ws).balance
        self.assertEqual(balance, Decimal("99"))

    def test_set_reply_mode(self):
        with self.plan(CommandAction(type="set_reply_mode", reply_mode="draft")):
            resp = self.client.post(self.url, {"text": "let me approve replies first"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(resp.json()["actions"][0]["ok"])
        self.assertEqual(CompanyProfile.objects.get(workspace=self.ws).reply_mode, "draft")

    def test_pause_rejects_other_workspace_campaign(self):
        other = Workspace.objects.create(name="Other", slug="ws-other")
        foreign = self.make_campaign(other)
        with self.plan(CommandAction(type="pause_segment", campaign_id=str(foreign.id))):
            resp = self.client.post(self.url, {"text": "pause it"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertFalse(resp.json()["actions"][0]["ok"])
        foreign.refresh_from_db()
        self.assertEqual(foreign.status, AutopilotCampaign.Status.ACTIVE)

    def test_pause_own_campaign(self):
        campaign = self.make_campaign(self.ws)
        with self.plan(CommandAction(type="pause_segment", campaign_id=str(campaign.id))):
            resp = self.client.post(self.url, {"text": "pause Seg"}, format="json")
        action = resp.json()["actions"][0]
        self.assertTrue(action["ok"])
        self.assertEqual(action["campaign_id"], str(campaign.id))
        campaign.refresh_from_db()
        self.assertEqual(campaign.status, AutopilotCampaign.Status.PAUSED)

    def test_add_segment_creates_and_launches_campaign(self):
        MailboxConnection.objects.create(
            workspace=self.ws, provider="gmail", email_address="me@seller.com", status="connected", daily_send_limit=30,
        )
        with self.plan(CommandAction(type="add_segment", segment_text="Principals of schools in Pune")), \
                patch("apps.outbound.services.ai.icp_from_text", return_value=icp_draft("Pune schools", 80, "Principal")), \
                patch("apps.outbound.services.ai.write_sequence", return_value=SEQUENCE), \
                patch("apps.outbound.tasks.run_autopilot_campaign.delay") as delay:
            with self.captureOnCommitCallbacks(execute=True):
                resp = self.client.post(self.url, {"text": "also target schools in Pune"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        action = resp.json()["actions"][0]
        self.assertTrue(action["ok"], action)
        campaign = AutopilotCampaign.objects.get(pk=action["campaign_id"])
        self.assertEqual(campaign.workspace_id, self.ws.id)
        self.assertEqual(campaign.status, AutopilotCampaign.Status.ACTIVE)
        self.assertEqual(campaign.icp.source, ICP.Source.USER)
        delay.assert_called_once_with(str(campaign.id))

    def test_add_segment_without_mailbox_waits(self):
        with self.plan(CommandAction(type="add_segment", segment_text="CFOs in Berlin")), \
                patch("apps.outbound.services.ai.icp_from_text", return_value=icp_draft("Berlin CFOs", 60, "CFO")), \
                patch("apps.outbound.services.ai.write_sequence", return_value=SEQUENCE):
            resp = self.client.post(self.url, {"text": "target CFOs in Berlin"}, format="json")
        action = resp.json()["actions"][0]
        self.assertTrue(action["ok"])
        self.assertIn("mailbox", action["label"])
        campaign = AutopilotCampaign.objects.get(pk=action["campaign_id"])
        self.assertNotEqual(campaign.status, AutopilotCampaign.Status.ACTIVE)

    def test_no_credits_returns_402(self):
        WorkspaceCreditBalance.objects.filter(workspace=self.ws).update(balance=Decimal("0"))
        with self.plan(CommandAction(type="none")) as interpret:
            resp = self.client.post(self.url, {"text": "how are we doing"}, format="json")
        self.assertEqual(resp.status_code, 402)
        interpret.assert_not_called()

    def test_ai_error_maps_to_503(self):
        from apps.outbound.services.ai import AIError

        with patch("apps.outbound.services.ai.interpret_command", side_effect=AIError("AI request failed.")):
            resp = self.client.post(self.url, {"text": "hello"}, format="json")
        self.assertEqual(resp.status_code, 503)
        self.assertEqual(resp.json()["error"], "AI request failed.")
