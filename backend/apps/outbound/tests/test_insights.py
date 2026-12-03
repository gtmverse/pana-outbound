"""Insights: period totals with deltas, zero-filled series, isolation, params."""

from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APIClient

from apps.email_campaigns.models import EmailSendLog, SendLogStatus
from apps.outbound.services.insights import build_insights, parse_days
from apps.outbound.tests.test_reply_agent import ReplyAgentBase, decision
from apps.workspaces.models import Workspace


class InsightsTests(ReplyAgentBase):
    def client_for(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client

    def url(self, ws=None, **params):
        query = "&".join(f"{k}={v}" for k, v in params.items())
        return f"/api/v1/{ws or self.workspace.id}/outbound/insights/" + (f"?{query}" if query else "")

    def test_totals_and_previous_period(self):
        # One send yesterday (fixture) + one 10 days ago -> previous 7-day period.
        EmailSendLog.objects.create(
            workspace=self.workspace, lead=self.lead, recipient_email="pat@prospect.io",
            sequence_enrollment=self.enrollment,
            sequence_step=self.sequence.steps.order_by("step_order")[1],
            mailbox_connection=self.mailbox, status=SendLogStatus.SENT,
            sent_at=timezone.now() - timedelta(days=10),
        )
        reply = self.make_reply()
        self.triage(reply, decision("interested"))
        data = build_insights(self.workspace.id, 7, now=timezone.now() + timedelta(minutes=1))
        self.assertEqual(data["totals"]["sent"], 1)
        self.assertEqual(data["previous"]["sent"], 1)
        self.assertEqual(data["totals"]["replies"], 1)
        self.assertEqual(data["totals"]["hot_leads"], 1)
        self.assertEqual(data["totals"]["reply_rate"], 1.0)
        seg = next(s for s in data["segments"] if s["id"] == str(self.campaign.id))
        self.assertEqual(seg["sent"], 1)
        self.assertEqual(seg["replies"], 1)
        self.assertEqual(seg["hot"], 1)
        self.assertIn({"intent": "interested", "count": 1}, data["intents"])

    def test_daily_series_is_zero_filled(self):
        data = build_insights(self.workspace.id, 30)
        self.assertEqual(len(data["daily"]), 30)
        self.assertEqual(sum(d["sent"] for d in data["daily"]), 1)
        self.assertEqual(data["daily"][-1]["date"], timezone.localdate().isoformat())
        self.assertTrue(all(d["sent"] == 0 for d in data["daily"][:-3]))

    def test_api_days_param(self):
        client = self.client_for()
        self.assertEqual(client.get(self.url()).json()["days"], 30)
        self.assertEqual(client.get(self.url(days=7)).json()["days"], 7)
        self.assertEqual(client.get(self.url(days=12)).status_code, 400)
        self.assertEqual(client.get(self.url(days="abc")).status_code, 400)
        self.assertIsNone(parse_days("x"))

    def test_other_workspace_sees_nothing(self):
        other = Workspace.objects.create(name="Other", slug="other-insights")
        data = build_insights(other.id, 30)
        self.assertEqual(data["totals"]["sent"], 0)
        self.assertEqual(data["segments"], [])
        self.assertEqual(sum(a["total"] for a in data["agents"]), 0)
