"""Prospect Emails tab: the rendered thread for one prospect."""

from unittest.mock import patch

from rest_framework.test import APIClient

from apps.outbound.tests.test_reply_agent import AI, ReplyAgentBase, decision


class ProspectEmailsTests(ReplyAgentBase):
    def url(self, lead_id=None):
        return f"/api/v1/{self.workspace.id}/outbound/prospects/{lead_id or self.lead.id}/emails/"

    def client_for(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client

    def test_thread_renders_sequence_email_with_opener_and_reply(self):
        with patch(AI, return_value=decision("question")):
            self.make_reply(body="How much does it cost?")
        res = self.client_for().get(self.url())
        self.assertEqual(res.status_code, 200)
        data = res.json()
        first = data["messages"][0]
        self.assertEqual(first["kind"], "sequence")
        self.assertEqual(first["agent"], "quill")
        self.assertEqual(first["step"], 1)
        self.assertNotIn("{lead_first_name}", first["body_html"] + first["subject"])
        replies = [m for m in data["messages"] if m["direction"] == "in"]
        self.assertEqual(len(replies), 1)
        self.assertIn("How much", replies[0]["body_text"])
        self.assertEqual(data["summary"]["sent"], 1)
        self.assertEqual(data["summary"]["replies"], 1)

    def test_upcoming_step_listed_for_active_enrollment(self):
        data = self.client_for().get(self.url()).json()
        self.assertEqual(len(data["upcoming"]), 1)
        self.assertEqual(data["upcoming"][0]["step"], 1)
        # The waiting email is readable before it is sent.
        self.assertTrue(data["upcoming"][0]["body_html"])
        self.assertNotIn("{lead_first_name}", data["upcoming"][0]["body_html"])
        self.assertTrue(data["upcoming"][0]["to"])

    def test_written_emails_show_before_any_mailbox_is_connected(self):
        from apps.email_campaigns.models import MailboxConnection, SequenceEnrollment
        from apps.outbound.models import CampaignLead

        SequenceEnrollment.objects.filter(lead=self.lead).delete()
        MailboxConnection.objects.filter(workspace=self.workspace).update(status="disconnected")
        CampaignLead.objects.update_or_create(
            campaign=self.campaign, lead=self.lead, defaults={"stage": "drafted", "apollo_person_id": "apx"},
        )
        data = self.client_for().get(self.url()).json()
        self.assertEqual(data["messages"], [])
        self.assertEqual(len(data["drafts"]), 1)
        draft = data["drafts"][0]
        self.assertEqual(draft["blocker"], "mailbox")
        self.assertEqual([e["step"] for e in draft["emails"]], [1, 2, 3])
        self.assertNotIn("{lead_first_name}", draft["emails"][0]["body_html"])

    def test_other_workspace_lead_is_404(self):
        import uuid

        res = self.client_for().get(self.url(uuid.uuid4()))
        self.assertEqual(res.status_code, 404)


MAILBOX_SEND = "apps.email_campaigns.services.mailbox_send.send_via_mailbox"


class ProspectSendTests(ReplyAgentBase):
    def url(self):
        return f"/api/v1/{self.workspace.id}/outbound/prospects/{self.lead.id}/emails/"

    def client_for(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client

    def ok(self, **kw):
        from types import SimpleNamespace

        return SimpleNamespace(success=True, error="", provider_message_id="m1", provider_thread_id="t1",
                               mime_message_id="<out-1@test>", **kw)

    def test_reply_threads_onto_conversation_and_shows_in_thread(self):
        self.log.mime_message_id = "<orig@test>"
        self.log.save(update_fields=["mime_message_id"])
        with patch(MAILBOX_SEND, return_value=self.ok()) as send:
            res = self.client_for().post(self.url(), {"body": "Thanks Pat, here are the details."}, format="json")
        self.assertEqual(res.status_code, 201)
        kwargs = send.call_args.kwargs
        self.assertEqual(kwargs["to"], "pat@prospect.io")
        self.assertEqual(kwargs["extra_headers"]["In-Reply-To"], "<orig@test>")
        self.assertTrue(kwargs["subject"].startswith("Re: "))
        manual = [m for m in res.json()["messages"] if m["kind"] == "manual"]
        self.assertEqual(len(manual), 1)
        self.assertEqual(manual[0]["body_text"], "Thanks Pat, here are the details.")
        self.assertEqual(res.json()["summary"]["by_you"], 1)

    def test_new_email_needs_subject_and_has_no_reply_headers(self):
        res = self.client_for().post(self.url(), {"body": "Hi", "new_thread": True}, format="json")
        self.assertEqual(res.status_code, 400)
        with patch(MAILBOX_SEND, return_value=self.ok()) as send:
            res = self.client_for().post(
                self.url(), {"body": "Hi Pat", "subject": "Quick idea", "new_thread": True}, format="json"
            )
        self.assertEqual(res.status_code, 201)
        self.assertIsNone(send.call_args.kwargs["extra_headers"])
        manual = [m for m in res.json()["messages"] if m["kind"] == "manual"]
        self.assertEqual(manual[0]["subject"], "Quick idea")
        self.assertTrue(manual[0]["new_thread"])

    def test_unsubscribed_prospect_is_blocked(self):
        from apps.email_campaigns.models import EmailUnsubscribe

        EmailUnsubscribe.objects.create(workspace=self.workspace, email="pat@prospect.io")
        with patch(MAILBOX_SEND) as send:
            res = self.client_for().post(self.url(), {"body": "Hello"}, format="json")
        self.assertEqual(res.status_code, 400)
        send.assert_not_called()

    def test_empty_body_rejected(self):
        res = self.client_for().post(self.url(), {"body": "  "}, format="json")
        self.assertEqual(res.status_code, 400)
