"""Reply agent: triage, actions, OOO resume, API. Claude and mailbox sends are mocked."""

from datetime import timedelta
from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.email_campaigns.models import (
    EmailSendLog,
    EmailUnsubscribe,
    EnrollmentStatus,
    SendLogStatus,
    SequenceEnrollment,
)
from apps.email_campaigns.services.reply_detection import store_detected_reply
from apps.leads.models import Lead, Person
from apps.outbound.models import CampaignLead, CompanyProfile, CreditReservation, ReplyTriage
from apps.outbound.services import reply_agent
from apps.outbound.services.reply_ai import ReplyDecision
from apps.outbound.tests.test_autopilot import AutopilotTestBase

AI = "apps.outbound.services.reply_ai.classify_and_draft"
SEND = "apps.email_campaigns.services.campaign_replies.reply_to_campaign_thread"


def decision(intent, *, confidence=90, body="Happy to share more: https://cal.com/acme", **kw):
    return ReplyDecision(intent=intent, confidence=confidence, summary=f"{intent} reply", reply_body=body, **kw)


class ReplyAgentBase(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.profile = CompanyProfile.objects.create(
            workspace=self.workspace,
            company_name="Seller",
            offering="Pipeline tool",
            booking_url="https://cal.com/acme",
            reply_mode="auto",
            status="ready",
        )
        person = Person.objects.create(primary_email="pat@prospect.io", full_name="Pat Lee")
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email="pat@prospect.io",
            first_name="Pat",
            last_name="Lee",
            company="Prospect Inc",
            job_title="VP Sales",
            source="autopilot",
        )
        self.enrollment = SequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead,
            status=EnrollmentStatus.ACTIVE,
            sender_connection=self.mailbox,
            current_step_order=1,
            next_send_at=timezone.now() + timedelta(days=3),
        )
        self.log = EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            recipient_email="pat@prospect.io",
            sequence_enrollment=self.enrollment,
            sequence_step=self.sequence.steps.order_by("step_order").first(),
            mailbox_connection=self.mailbox,
            status=SendLogStatus.SENT,
            sent_at=timezone.now() - timedelta(days=1),
        )
        self.cl = CampaignLead.objects.create(
            campaign=self.campaign,
            lead=self.lead,
            apollo_person_id="ap1",
            stage=CampaignLead.Stage.ENROLLED,
            personalization={"opener": "Saw your Austin office."},
        )
        self._n = 0

    def make_reply(self, body="Sounds interesting, tell me more.", subject="Re: hi", **kw):
        self._n += 1
        self.enrollment.refresh_from_db()
        return store_detected_reply(
            self.enrollment,
            self.log,
            {
                "provider_message_id": f"in-{self._n}",
                "from_email": "pat@prospect.io",
                "subject": subject,
                "body_text": body,
                "received_at": (timezone.now() + timedelta(seconds=self._n)).isoformat(),
                **kw,
            },
        )

    def triage(self, reply, dec=None, *, send_side_effect=None):
        with patch(AI, return_value=dec) as ai, patch(SEND, side_effect=send_side_effect) as send:
            t = reply_agent.triage_reply(reply.id)
        return t, ai, send


@override_settings(PRODUCT_CREDITS_PRIMARY=True)
class TriageTests(ReplyAgentBase):
    def test_interested_auto_replies_and_marks_hot(self):
        t, ai, send = self.triage(self.make_reply(), decision("interested"))
        self.assertEqual(t.intent, "interested")
        self.assertEqual(t.action, ReplyTriage.Action.AUTO_REPLIED)
        self.assertIn("cal.com", t.sent_body)
        send.assert_called_once()
        self.assertEqual(send.call_args.args[1], f"email:{self.enrollment.id}")
        self.cl.refresh_from_db()
        self.assertEqual(self.cl.stage, CampaignLead.Stage.INTERESTED)
        self.assertEqual(
            CreditReservation.objects.filter(action="outbound_reply_ai", status="confirmed").count(), 1
        )
        self.assertEqual(t.campaign_lead_id, self.cl.id)

    def test_meeting_sets_meeting_stage(self):
        t, _, _ = self.triage(self.make_reply("Tuesday 2pm works"), decision("meeting", body="Tuesday 2pm works, invite coming."))
        self.cl.refresh_from_db()
        self.assertEqual(self.cl.stage, CampaignLead.Stage.MEETING)
        self.assertEqual(t.action, ReplyTriage.Action.AUTO_REPLIED)

    def test_question_low_confidence_drafts(self):
        t, _, send = self.triage(self.make_reply("Does it work with Pipedrive?"), decision("question", confidence=50))
        self.assertEqual(t.action, ReplyTriage.Action.DRAFT_READY)
        self.assertTrue(t.draft)
        send.assert_not_called()

    def test_draft_mode_never_sends(self):
        self.profile.reply_mode = "draft"
        self.profile.save()
        t, _, send = self.triage(self.make_reply(), decision("interested"))
        self.assertEqual(t.action, ReplyTriage.Action.DRAFT_READY)
        send.assert_not_called()

    def test_off_mode_classifies_only(self):
        self.profile.reply_mode = "off"
        self.profile.save()
        t, _, send = self.triage(self.make_reply(), decision("interested"))
        self.assertEqual(t.intent, "interested")
        self.assertEqual(t.action, ReplyTriage.Action.NONE)
        self.assertEqual(t.draft, "")
        send.assert_not_called()

    def test_objection_is_draft_only(self):
        t, _, send = self.triage(self.make_reply("Too expensive for us"), decision("objection"))
        self.assertEqual(t.action, ReplyTriage.Action.DRAFT_READY)
        send.assert_not_called()

    def test_auto_reply_cap_per_thread(self):
        for _ in range(2):
            t, _, send = self.triage(self.make_reply(), decision("interested"))
            self.assertEqual(t.action, ReplyTriage.Action.AUTO_REPLIED)
        t, _, send = self.triage(self.make_reply("one more question"), decision("question"))
        self.assertEqual(t.action, ReplyTriage.Action.DRAFT_READY)
        send.assert_not_called()

    def test_send_failure_falls_back_to_draft(self):
        t, _, _ = self.triage(self.make_reply(), decision("interested"), send_side_effect=RuntimeError("smtp down"))
        self.assertEqual(t.action, ReplyTriage.Action.DRAFT_READY)
        self.assertIn("smtp down", t.error)

    def test_not_interested_stops(self):
        t, _, send = self.triage(self.make_reply("Not interested, thanks"), decision("not_interested", body=""))
        self.assertEqual(t.action, ReplyTriage.Action.STOPPED)
        self.enrollment.refresh_from_db()
        self.assertIsNone(self.enrollment.next_send_at)
        self.assertEqual(self.enrollment.status, EnrollmentStatus.REPLIED)
        self.cl.refresh_from_db()
        self.assertEqual(self.cl.stage, CampaignLead.Stage.NOT_INTERESTED)
        send.assert_not_called()

    def test_unsubscribe_rule_suppresses_without_ai(self):
        t, ai, _ = self.triage(self.make_reply("Please remove me from your list."))
        ai.assert_not_called()
        self.assertEqual(t.intent, "unsubscribe")
        self.assertEqual(t.action, ReplyTriage.Action.STOPPED)
        self.assertTrue(EmailUnsubscribe.objects.filter(workspace=self.workspace, email="pat@prospect.io").exists())
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.UNSUBSCRIBED)

    def test_ooo_rule_reschedules_and_resumes(self):
        t, ai, _ = self.triage(self.make_reply("I'm away until Monday.", subject="Automatic reply: hi"))
        ai.assert_not_called()
        self.assertEqual(t.intent, "out_of_office")
        self.assertEqual(t.action, ReplyTriage.Action.RESCHEDULED)
        self.assertGreater(t.resume_at, timezone.now() + timedelta(days=6))

        # Not due yet: nothing happens.
        self.assertEqual(reply_agent.resume_out_of_office()["resumed"], 0)
        ReplyTriage.objects.filter(id=t.id).update(resume_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(reply_agent.resume_out_of_office()["resumed"], 1)
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.ACTIVE)
        self.assertIsNotNone(self.enrollment.next_send_at)

    def test_ooo_ai_return_date(self):
        back = (timezone.now() + timedelta(days=12)).date().isoformat()
        t, _, _ = self.triage(
            self.make_reply("Back soon, contact my colleague for urgent things."),
            decision("out_of_office", body="", return_date=back),
        )
        self.assertEqual(t.resume_at.date().isoformat(), (timezone.now() + timedelta(days=13)).date().isoformat())

    def test_ooo_not_resumed_after_human_reply(self):
        t, _, _ = self.triage(self.make_reply("Away", subject="Out of office"))
        self.triage(self.make_reply("Actually, let's talk"), decision("interested"))
        ReplyTriage.objects.filter(id=t.id).update(resume_at=timezone.now() - timedelta(minutes=1))
        result = reply_agent.resume_out_of_office()
        self.assertEqual(result, {"resumed": 0, "skipped": 1})

    def test_insufficient_credits(self):
        self.set_balance("0")
        t, ai, send = self.triage(self.make_reply(), decision("interested"))
        ai.assert_not_called()
        self.assertEqual(t.action, ReplyTriage.Action.NONE)
        self.assertIn("credits", t.error)

    def test_ai_error_marks_failed_and_releases(self):
        from apps.outbound.services.ai import AIError

        with patch(AI, side_effect=AIError("AI service is busy")), patch(SEND):
            t = reply_agent.triage_reply(self.make_reply().id)
        self.assertEqual(t.action, ReplyTriage.Action.FAILED)
        self.assertFalse(CreditReservation.objects.filter(status="reserved").exists())

    def test_idempotent(self):
        reply = self.make_reply()
        self.triage(reply, decision("interested"))
        t, ai, send = self.triage(reply, decision("interested"))
        ai.assert_not_called()
        send.assert_not_called()
        self.assertEqual(ReplyTriage.objects.filter(reply=reply).count(), 1)

    def test_signal_queues_triage_on_commit(self):
        with patch("apps.outbound.reply_tasks.triage_reply.delay") as delay:
            with self.captureOnCommitCallbacks(execute=True):
                reply = self.make_reply()
        delay.assert_called_once_with(str(reply.id))

    def test_strip_quoted(self):
        text = "Yes, let's talk.\n\nOn Mon, Jan 1, 2026 at 9:00 AM Alex <a@x.com> wrote:\n> hi"
        self.assertEqual(reply_agent.strip_quoted(text), "Yes, let's talk.")

    def test_thread_context_includes_sent_step_and_opener(self):
        reply = self.make_reply()
        ctx = reply_agent.load_context(reply)
        self.assertEqual(ctx.campaign_lead, self.cl)
        self.assertEqual(ctx.thread[0]["direction"], "seller")
        self.assertIn("Saw your Austin office.", ctx.thread[0]["body"])


@override_settings(PRODUCT_CREDITS_PRIMARY=True, ROOT_URLCONF="apps.outbound.tests.reply_test_urls")
class ReplyApiTests(ReplyAgentBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound/replies"
        self.profile.reply_mode = "draft"
        self.profile.save()
        self.t, _, _ = self.triage(self.make_reply(), decision("interested"))

    def test_list_and_filter(self):
        resp = self.client.get(f"{self.base}/?intent=interested,meeting")
        self.assertEqual(resp.status_code, 200, resp.content)
        row = resp.data["results"][0]
        self.assertEqual(row["thread_id"], f"email:{self.enrollment.id}")
        self.assertEqual(row["lead"]["company"], "Prospect Inc")
        self.assertEqual(row["campaign"]["id"], str(self.campaign.id))
        self.assertEqual(row["action"], "draft_ready")
        resp = self.client.get(f"{self.base}/?intent=not_interested")
        self.assertEqual(resp.data["count"], 0)

    def test_send_edited_body_once(self):
        with patch(SEND) as send:
            resp = self.client.post(f"{self.base}/{self.t.id}/send/", {"body": "Edited answer"}, format="json")
            self.assertEqual(resp.status_code, 200, resp.content)
            self.assertEqual(resp.data["action"], "sent")
            self.assertEqual(resp.data["sent_body"], "Edited answer")
            again = self.client.post(f"{self.base}/{self.t.id}/send/", {}, format="json")
        self.assertEqual(again.status_code, 400)
        send.assert_called_once()

    def test_answer_goes_out_after_outreach_used_the_daily_limit(self):
        from datetime import date

        from apps.email_campaigns.services import mailbox_send

        self.mailbox.daily_send_count = self.mailbox.daily_send_limit
        self.mailbox.daily_send_reset_at = date.today()
        self.mailbox.save()
        sent = mailbox_send.SendResult(success=True, provider_message_id="m1", mime_message_id="<m1@x>")
        with patch("apps.email_campaigns.services.campaign_replies.send_via_mailbox", return_value=sent) as send:
            resp = self.client.post(f"{self.base}/{self.t.id}/send/", {}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(send.call_args.kwargs["conversation"])
        # The real limit check lets the answer through but still stops new outreach.
        self.assertIsNone(mailbox_send.check_send_limit(self.mailbox, conversation=True))
        self.assertIn("Daily send limit (30)", mailbox_send.check_send_limit(self.mailbox))
        self.mailbox.daily_send_count = 60
        self.mailbox.save()
        self.assertIn("for replies (60)", mailbox_send.check_send_limit(self.mailbox, conversation=True))
        self.mailbox.daily_send_count = 0
        self.mailbox.paused_reason = "High bounce rate"
        self.mailbox.save()
        self.assertIn("paused", mailbox_send.check_send_limit(self.mailbox, conversation=True))

    def test_send_failure_keeps_draft(self):
        with patch(SEND, side_effect=RuntimeError("No connected mailbox")):
            resp = self.client.post(f"{self.base}/{self.t.id}/send/", {}, format="json")
        self.assertEqual(resp.status_code, 400)
        self.t.refresh_from_db()
        self.assertEqual(self.t.action, "draft_ready")

    def test_dismiss_and_retriage(self):
        resp = self.client.post(f"{self.base}/{self.t.id}/dismiss/")
        self.assertEqual(resp.data["action"], "dismissed")
        with patch(AI, return_value=decision("question", confidence=40)), patch(SEND):
            resp = self.client.post(f"{self.base}/{self.t.id}/retriage/")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.data["intent"], "question")

    def test_other_workspace_404(self):
        from apps.workspaces.models import Workspace

        other = Workspace.objects.create(name="Other", slug="other-ws")
        resp = self.client.post(f"/api/v1/{other.id}/outbound/replies/{self.t.id}/dismiss/")
        self.assertIn(resp.status_code, (403, 404))

    def test_inbox_thread_payload_has_triage(self):
        from apps.email_campaigns.services.campaign_replies import (
            get_campaign_reply_thread,
            list_campaign_reply_threads,
        )

        listing = list_campaign_reply_threads(self.workspace.id, channel="email")
        self.assertEqual(listing["results"][0]["triage"]["intent"], "interested")
        thread = get_campaign_reply_thread(self.workspace.id, f"email:{self.enrollment.id}")
        self.assertEqual(thread["triage"]["action"], "draft_ready")
        inbound = [m for m in thread["messages"] if m["direction"] == "inbound"]
        self.assertEqual(inbound[0]["triage"]["id"], str(self.t.id))
