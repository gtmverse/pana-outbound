"""Editing a live project: upcoming emails of people already in a sequence."""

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
