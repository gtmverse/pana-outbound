"""Editing a live project: upcoming emails of people already in a sequence."""

from django.utils import timezone
from rest_framework.test import APIClient

from apps.outbound.tests.test_reply_agent import ReplyAgentBase


class LiveEmailsTests(ReplyAgentBase):
    def client_for(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client

    def list_url(self, live=True):
        base = f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}/drafts/"
        return base + ("?live=1" if live else "")

    def save_url(self):
        return f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}/drafts/{self.cl.id}/"

    def orders(self):
        return list(self.sequence.steps.order_by("step_order").values_list("step_order", flat=True))

    def test_live_list_includes_enrolled_people_with_sent_flags(self):
        self.assertEqual(self.client_for().get(self.list_url(live=False)).json()["drafts"], [])
        drafts = self.client_for().get(self.list_url()).json()["drafts"]
        self.assertEqual(len(drafts), 1)
        self.assertEqual(drafts[0]["stage"], "enrolled")
        sent = {e["step"]: e["sent"] for e in drafts[0]["emails"]}
        first, *rest = self.orders()
        self.assertTrue(sent[first])
        self.assertTrue(rest and not any(sent[o] for o in rest))

    def test_unsent_step_can_be_edited_and_is_used_when_sending(self):
        from apps.email_campaigns.services.template_render import step_content_for_lead

        order = self.orders()[1]
        res = self.client_for().post(
            self.save_url(),
            {"emails": [{"step": order, "subject": "New angle", "body": "Hi Pat,\n\nA better idea."}]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["stage"], "enrolled")
        self.lead.refresh_from_db()
        step = self.sequence.steps.get(step_order=order)
        subject, body = step_content_for_lead(step, self.lead)
        self.assertEqual(subject, "New angle")
        self.assertIn("A better idea.", body)

    def test_sent_step_cannot_be_changed(self):
        order = self.orders()[0]
        res = self.client_for().post(
            self.save_url(), {"emails": [{"step": order, "subject": "x", "body": "y"}]}, format="json"
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("already sent", str(res.content))

    def test_enrolled_person_cannot_be_sent_again(self):
        emails = [{"step": o, "subject": "s", "body": "b"} for o in self.orders()[1:]]
        res = self.client_for().post(self.save_url(), {"emails": emails, "send": True}, format="json")
        self.assertEqual(res.status_code, 400)


class PauseBeforeMailboxTests(ReplyAgentBase):
    """A segment still finding people before a mailbox can be paused and run again."""

    def act(self, action):
        client = APIClient()
        client.force_authenticate(self.user)
        return client.post(f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}/{action}/", {}, format="json")

    def test_pause_and_resume_a_draft_waiting_for_a_mailbox(self):
        self.campaign.mailboxes.clear()
        self.campaign.status, self.campaign.auto_created = "draft", True
        self.campaign.save(update_fields=["status", "auto_created"])
        res = self.act("pause")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["status"], "paused")
        with self.captureOnCommitCallbacks(execute=False):
            res = self.act("resume")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["status"], "draft")

    def test_a_draft_made_by_hand_cant_be_paused(self):
        self.campaign.status, self.campaign.auto_created = "draft", False
        self.campaign.save(update_fields=["status", "auto_created"])
        self.assertEqual(self.act("pause").status_code, 409)


class SendNowTests(ReplyAgentBase):
    """Send now: one person's next email goes out without waiting; addresses stay hidden."""

    def client_for(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client

    def url(self, cl):
        return f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}/drafts/{cl.id}/send-now/"

    def test_drafts_hide_the_email_and_show_the_cost(self):
        data = self.client_for().get(
            f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}/drafts/?live=1"
        ).json()
        self.assertEqual(data["drafts"][0]["email"], "p•••@p•••••••.io")
        self.assertNotIn("pat@prospect.io", str(data))
        self.assertIn("send_cost", data)
        self.assertIn("lead_cost", data)

    def test_mask_email(self):
        from apps.outbound.services.autopilot import mask_email

        self.assertEqual(mask_email("tom.farah@silverworks.io"), "t" + "•" * 8 + "@s" + "•" * 10 + ".io")
        self.assertEqual(mask_email("pat@x.io"), "p•••@x•••.io")
        self.assertEqual(mask_email(""), "")

    def test_send_now_moves_the_next_email_to_now(self):
        from unittest.mock import patch

        with patch("apps.email_campaigns.tasks.send_sequence_step_task.delay") as send, self.captureOnCommitCallbacks(execute=True):
            res = self.client_for().post(self.url(self.cl), {}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.enrollment.refresh_from_db()
        self.assertLessEqual(self.enrollment.next_send_at, timezone.now())
        send.assert_called_once_with(str(self.enrollment.id))

    def test_send_now_needs_a_mailbox(self):
        self.campaign.mailboxes.clear()
        res = self.client_for().post(self.url(self.cl), {}, format="json")
        self.assertEqual(res.status_code, 409)
