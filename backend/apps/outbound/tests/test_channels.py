"""Multichannel (email + LinkedIn) sequences for autopilot segments."""

from unittest.mock import patch

from rest_framework.test import APIClient

from apps.email_campaigns.models import EnrollmentStatus, SequenceEnrollment, SequenceStatus
from apps.leads.models import Lead, Person
from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInSequenceEnrollment
from apps.linkedin_campaigns.models.connection import LinkedInConnectionStatus
from apps.linkedin_campaigns.models.sequence import LinkedInEnrollmentStatus, LinkedInSequenceStatus
from apps.outbound.models import AutopilotCampaign, CampaignLead
from apps.outbound.services import channels
from apps.outbound.services.ai import LinkedInCopy, SequenceDraft, SequenceStepDraft
from apps.outbound.services.campaign_builder import CampaignBuildError, auto_create_campaign
from apps.outbound.tests.test_autopilot import AutopilotTestBase

E = {"channel": "email", "action": "email"}


def li(action, wait=0):
    return {"channel": "linkedin", "action": action, "wait_days": wait}


def email(wait=0):
    return {**E, "wait_days": wait}


PLAN = [li("view_profile"), email(1), li("invite", 2), email(2), li("message", 3)]


class CleanStepsTests(AutopilotTestBase):
    def test_empty_plan_is_three_emails(self):
        self.assertEqual(channels.email_count(channels.clean_steps([])), 3)

    def test_rules(self):
        cases = {
            "at least one email": [li("view_profile")],
            "connection request before": [email(), li("message")],
            "one LinkedIn connection request": [email(), li("invite"), li("invite")],
            "10 steps": [email()] * 11,
            "isn't an email": [{"channel": "sms", "action": "x"}],
        }
        for msg, plan in cases.items():
            with self.subTest(msg), self.assertRaises(channels.ChannelPlanError) as ctx:
                channels.clean_steps(plan)
            self.assertIn(msg, str(ctx.exception))

    def test_wait_days_are_clamped(self):
        steps = channels.clean_steps([email(-4), email(99)])
        self.assertEqual([s["wait_days"] for s in steps], [0, 30])

    def test_delays_per_channel(self):
        # days: view 0, email 1, invite 3, email 5, message 8
        self.assertEqual(channels.channel_delays(PLAN, "email"), [1, 4])
        self.assertEqual(channels.channel_delays(PLAN, "linkedin"), [0, 3, 5])


class MultichannelBuildTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.account = LinkedInConnection.objects.create(
            workspace=self.workspace, label="Me", status=LinkedInConnectionStatus.CONNECTED,
        )

    def build(self, plan=PLAN, accounts=None):
        draft = SequenceDraft(steps=[
            SequenceStepDraft(delay_days=0, subject=f"s{i}", body=f"b{i}") for i in range(3)
        ])
        copy = LinkedInCopy(invite_note="Hi {first_name}, keen to connect.", messages=["Thanks for connecting!"])
        with patch("apps.outbound.services.ai.write_sequence", return_value=draft) as writer, \
                patch("apps.outbound.services.ai.write_linkedin_copy", return_value=copy):
            campaign = auto_create_campaign(
                workspace=self.workspace, icp=self.icp, mailbox_ids=[str(self.mailbox.id)],
                name="Multi", user=self.user, channel_steps=plan,
                linkedin_connection_ids=[str(a.id) for a in (accounts if accounts is not None else [self.account])],
            )
        self.writer = writer
        return campaign

    def test_builds_both_channels_with_planned_timing(self):
        campaign = self.build()
        self.assertEqual(self.writer.call_args.kwargs["steps"], 2)
        email_steps = list(campaign.email_sequence.steps.order_by("step_order"))
        self.assertEqual([s.delay_days for s in email_steps], [1, 4])

        seq = campaign.linkedin_sequence
        self.assertEqual(seq.status, LinkedInSequenceStatus.DRAFT)
        steps = list(seq.steps.order_by("step_order"))
        self.assertEqual([s.action_type for s in steps], ["view_profile", "connection_request", "message"])
        self.assertEqual([s.delay_days for s in steps], [0, 3, 5])
        view, invite, message = steps
        self.assertEqual(view.next_step_yes, invite)
        self.assertEqual(invite.next_step_yes, message)
        self.assertIsNone(invite.next_step_no)  # no step after the message that works without a connection
        self.assertTrue(invite.send_note)
        self.assertEqual(message.message_text, "Thanks for connecting!")
        self.assertEqual(campaign.channel_steps[0]["action"], "view_profile")

    def test_declined_invite_skips_messages(self):
        campaign = self.build([email(), li("invite"), li("message", 2), li("view_profile", 1)])
        invite, message, view = campaign.linkedin_sequence.steps.order_by("step_order")
        self.assertEqual(invite.next_step_yes, message)
        self.assertEqual(invite.next_step_no, view)

    def test_linkedin_steps_need_a_connected_account(self):
        self.account.status = LinkedInConnectionStatus.DISCONNECTED
        self.account.save(update_fields=["status"])
        with self.assertRaises(CampaignBuildError):
            self.build()

    def test_email_only_plan_has_no_linkedin_sequence(self):
        campaign = self.build([email(), email(2)], accounts=[])
        self.assertIsNone(campaign.linkedin_sequence)
        self.assertEqual(campaign.email_sequence.steps.count(), 2)

    def test_api_creates_and_launch_activates_linkedin(self):
        client = APIClient()
        client.force_authenticate(self.user)
        draft = SequenceDraft(steps=[SequenceStepDraft(delay_days=0, subject="s", body="b")] * 2)
        with patch("apps.outbound.services.ai.write_sequence", return_value=draft), \
                patch("apps.outbound.services.ai.write_linkedin_copy", return_value=LinkedInCopy(invite_note="", messages=["Hi"])):
            resp = client.post(f"/api/v1/{self.workspace.id}/outbound/campaigns/auto-create/", {
                "icp_id": str(self.icp.id), "mailbox_ids": [str(self.mailbox.id)],
                "channel_steps": PLAN, "linkedin_connection_ids": [str(self.account.id)],
            }, format="json")
        self.assertEqual(resp.status_code, 201, resp.content)
        body = resp.json()
        self.assertEqual(len(body["channel_steps"]), 5)
        campaign = AutopilotCampaign.objects.get(pk=body["id"])
        with patch("apps.outbound.tasks.run_autopilot_campaign.delay"):
            resp = client.post(f"/api/v1/{self.workspace.id}/outbound/campaigns/{campaign.id}/launch/")
        self.assertEqual(resp.status_code, 200, resp.content)
        campaign.refresh_from_db()
        self.assertEqual(campaign.linkedin_sequence.status, LinkedInSequenceStatus.ACTIVE)
        self.assertEqual(campaign.email_sequence.status, SequenceStatus.ACTIVE)


class CrossChannelTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        account = LinkedInConnection.objects.create(
            workspace=self.workspace, label="Me", status=LinkedInConnectionStatus.CONNECTED,
        )
        self.campaign.linkedin_sequence = channels.build_linkedin_sequence(
            workspace=self.workspace, name="Camp", steps=[email(), li("invite"), li("message", 2)],
            copy=LinkedInCopy(invite_note="", messages=["Hi"]), accounts=[account],
        )
        self.campaign.save(update_fields=["linkedin_sequence"])
        person = Person.objects.create(primary_email="pat@acme.io", full_name="Pat Lee")
        self.lead = Lead.objects.create(
            workspace=self.workspace, person=person, first_name="Pat", email="pat@acme.io",
            linkedin_url="https://www.linkedin.com/in/pat",
        )

    def test_enroll_skips_without_profile(self):
        self.lead.linkedin_url = ""
        self.assertIn("No LinkedIn profile", channels.enroll_linkedin(self.campaign, self.lead))

    def test_enroll_starts_linkedin(self):
        self.assertEqual(channels.enroll_linkedin(self.campaign, self.lead), "")
        self.assertTrue(LinkedInSequenceEnrollment.objects.filter(
            sequence=self.campaign.linkedin_sequence, lead=self.lead).exists())

    def test_email_reply_stops_linkedin(self):
        channels.enroll_linkedin(self.campaign, self.lead)
        SequenceEnrollment.objects.create(sequence=self.sequence, lead=self.lead, status=EnrollmentStatus.REPLIED)
        self.assertEqual(channels.stop_other_channel(self.campaign), 1)
        enrollment = LinkedInSequenceEnrollment.objects.get(lead=self.lead)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.STOPPED)

    def test_linkedin_reply_stops_email(self):
        channels.enroll_linkedin(self.campaign, self.lead)
        LinkedInSequenceEnrollment.objects.filter(lead=self.lead).update(status=LinkedInEnrollmentStatus.REPLIED)
        SequenceEnrollment.objects.create(sequence=self.sequence, lead=self.lead, status=EnrollmentStatus.ACTIVE)
        cl = CampaignLead.objects.create(
            campaign=self.campaign, apollo_person_id="ap9",
            lead=self.lead, stage=CampaignLead.Stage.ENROLLED,
        )
        channels.stop_other_channel(self.campaign)
        self.assertEqual(SequenceEnrollment.objects.get(lead=self.lead).status, EnrollmentStatus.REPLIED)
        cl.refresh_from_db()
        self.assertEqual(cl.stage, CampaignLead.Stage.REPLIED)


class StepCopyTests(MultichannelBuildTests):
    """Copy shown and edited before launch."""

    def written_plan(self):
        return [
            {**li("view_profile")},
            {**email(1), "subject": "My subject", "body": "My body {first_name}"},
            {**li("invite", 1), "text": ""},
            {**email(3), "subject": "Second", "body": "Second body"},
            {**li("message", 2), "text": "Edited message"},
        ]

    def test_clean_steps_keeps_copy(self):
        steps = channels.clean_steps(self.written_plan())
        self.assertEqual(steps[1]["subject"], "My subject")
        self.assertEqual(steps[2]["text"], "")
        self.assertFalse(channels.missing_copy(steps))
        self.assertTrue(channels.needs_copy({"channel": "linkedin", "action": "invite", "wait_days": 0}))

    def test_written_copy_is_used_without_ai_or_charge(self):
        from apps.billing.models import WorkspaceCreditBalance

        before = WorkspaceCreditBalance.objects.get(workspace=self.workspace).balance
        with patch("apps.outbound.services.ai.write_sequence") as writer, \
                patch("apps.outbound.services.ai.write_linkedin_copy") as li_writer:
            campaign = auto_create_campaign(
                workspace=self.workspace, icp=self.icp, mailbox_ids=[str(self.mailbox.id)],
                name="Written", user=self.user, channel_steps=self.written_plan(),
                linkedin_connection_ids=[str(self.account.id)],
            )
        writer.assert_not_called()
        li_writer.assert_not_called()
        self.assertEqual(WorkspaceCreditBalance.objects.get(workspace=self.workspace).balance, before)
        first = campaign.email_sequence.steps.order_by("step_order").first()
        self.assertEqual(first.subject, "My subject")
        self.assertIn("My body", first.body_html)
        invite, message = campaign.linkedin_sequence.steps.filter(
            action_type__in=["connection_request", "message"]).order_by("step_order")
        self.assertFalse(invite.send_note)
        self.assertEqual(message.message_text, "Edited message")

    def test_write_copy_api_fills_only_missing_steps(self):
        client = APIClient()
        client.force_authenticate(self.user)
        plan = self.written_plan()
        del plan[3]["subject"], plan[3]["body"]  # second email not written yet
        draft = SequenceDraft(steps=[
            SequenceStepDraft(delay_days=0, subject="AI one", body="AI body one"),
            SequenceStepDraft(delay_days=0, subject="AI two", body="AI body two"),
        ])
        with patch("apps.outbound.services.ai.write_sequence", return_value=draft), \
                patch("apps.outbound.services.ai.write_linkedin_copy") as li_writer:
            resp = client.post(f"/api/v1/{self.workspace.id}/outbound/campaigns/write-copy/",
                               {"icp_id": str(self.icp.id), "channel_steps": plan}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        steps = resp.json()["steps"]
        self.assertEqual(steps[1]["subject"], "My subject")  # kept
        self.assertEqual(steps[3]["subject"], "AI two")  # filled in its position
        self.assertEqual(steps[4]["text"], "Edited message")
        li_writer.assert_not_called()  # every LinkedIn step already had copy
