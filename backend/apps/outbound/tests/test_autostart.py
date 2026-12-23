"""Autostart pipeline, auto-unblocking, optimizer and ICP expansion. Claude,
Apollo and the website fetcher are mocked."""

from contextlib import ExitStack
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing.models import WorkspaceCreditBalance
from apps.email_campaigns.models import (
    EmailReply,
    EmailSendLog,
    MailboxConnection,
    SendLogStatus,
    SequenceEnrollment,
)
from apps.outbound.models import AutopilotCampaign, AutostartJob, CampaignLead, CompanyProfile, ICP, ReplyTriage
from apps.outbound.services import autopilot, autostart, optimizer
from apps.outbound.services.ai import (
    ApolloFilters,
    CompanyAnalysis,
    Exclusions,
    ICPDraft,
    Persona,
    SequenceDraft,
    SequenceStepDraft,
)
from apps.outbound.tests.test_autopilot import full_person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()
Perf = AutopilotCampaign.Performance


def icp_draft(name, fit, title="Head of Sales"):
    return ICPDraft(
        name=name, description=f"{name} desc", filters=ApolloFilters(person_titles=[title]),
        persona=Persona(pains=["p"], angle="a"), exclusions=Exclusions(domains=["seller.com"]),
        fit_score=fit,
    )


ANALYSIS = CompanyAnalysis(
    company_name="Seller", summary="Seller sells pipeline.", offering="Pipeline tool",
    value_props=["v"], proof_points=[], target_customers=["SaaS"], competitors=[], tone="direct",
    icps=[icp_draft("RevOps", 70, "RevOps"), icp_draft("Sales leaders", 92), icp_draft("Founders", 55, "Founder")],
)
SEQUENCE = SequenceDraft(steps=[
    SequenceStepDraft(delay_days=0, subject="hi", body="{personalized_line}\n\nBody\n\n{sender_name}"),
    SequenceStepDraft(delay_days=3, subject="re", body="Follow up\n\n{sender_name}"),
])


@override_settings(PRODUCT_CREDITS_PRIMARY=True, OUTBOUND_MAX_LEADS_PER_TICK=25)
class AutostartBase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="owner@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="WS", slug="ws-autostart")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin", is_active=True)
        self.set_balance("500")
        self.counter = 0

    def set_balance(self, value):
        WorkspaceCreditBalance.objects.update_or_create(
            workspace=self.workspace, defaults={"balance": Decimal(value)}
        )

    def add_mailbox(self, email="sender@seller.com"):
        return MailboxConnection.objects.create(
            workspace=self.workspace, provider="gmail", email_address=email,
            status="connected", daily_send_limit=30,
        )

    def fake_page(self, icp, per_page=25):
        # Each ICP has two people, then runs out.
        if icp.apollo_next_page > 1:
            icp.is_exhausted = True
            icp.save(update_fields=["is_exhausted"])
            return []
        icp.apollo_next_page = 2
        icp.save(update_fields=["apollo_next_page"])
        rows = []
        for _ in range(2):
            self.counter += 1
            rows.append({"id": f"ap{self.counter}", "first_name": f"Pat{self.counter}",
                         "organization": {"name": f"Acme {self.counter}", "primary_domain": f"acme{self.counter}.io"}})
        return rows

    def mocks(self, stack: ExitStack):
        stack.enter_context(patch("apps.outbound.services.website.fetch_site_text", return_value="x" * 500))
        stack.enter_context(patch("apps.outbound.services.ai.analyze_company", return_value=ANALYSIS))
        stack.enter_context(patch("apps.outbound.services.ai.describe_business", return_value=ANALYSIS))
        stack.enter_context(patch("apps.outbound.services.ai.write_sequence", return_value=SEQUENCE))
        stack.enter_context(patch("apps.outbound.services.ai.write_opener", return_value="Saw the new hub."))
        from apps.outbound.tests.test_autopilot import fake_prospect_emails, fake_research

        stack.enter_context(patch("apps.outbound.services.ai.research_company", side_effect=fake_research))

        stack.enter_context(patch("apps.outbound.services.ai.write_prospect_emails", side_effect=fake_prospect_emails))
        stack.enter_context(patch("apps.outbound.services.apollo_sourcing.preview", return_value={"total": 100}))
        stack.enter_context(patch("apps.outbound.services.apollo_sourcing.fetch_next_page", side_effect=self.fake_page))
        stack.enter_context(patch(
            "apps.outbound.services.apollo_sourcing.unlock_person",
            side_effect=lambda apollo_id, workspace_id=None: full_person(apollo_id),
        ))
        # Exhausted autostart campaigns would otherwise try to expand via AI.
        stack.enter_context(patch("apps.outbound.services.autostart.expand_campaign", return_value=None))

    def run_job(self, **kwargs):
        kwargs.setdefault("website_url", "https://seller.com")
        with ExitStack() as stack:
            self.mocks(stack)
            with self.captureOnCommitCallbacks(execute=False):
                job = autostart.start(self.workspace, user=self.user, **kwargs)
            autostart.run(job.id)
        job.refresh_from_db()
        return job


class AutostartPipelineTests(AutostartBase):
    def steps(self, job):
        return {s["key"]: s for s in job.steps}

    def test_website_with_mailbox_goes_live(self):
        self.add_mailbox()
        job = self.run_job()
        self.assertEqual(job.status, AutostartJob.Status.DONE, job.steps)
        self.assertTrue(all(s["status"] == "done" for s in job.steps), job.steps)
        campaigns = list(job.campaigns.all())
        self.assertEqual(len(campaigns), 3)
        for c in campaigns:
            self.assertEqual(c.status, AutopilotCampaign.Status.ACTIVE)
            self.assertTrue(c.auto_created)
            self.assertEqual(c.mode, AutopilotCampaign.Mode.AUTOPILOT)
        # Best fit first, scores kept.
        self.assertEqual(
            list(ICP.objects.order_by("-fit_score").values_list("name", "fit_score")),
            [("Sales leaders", 92), ("RevOps", 70), ("Founders", 55)],
        )
        self.assertIn("Sales leaders (92%)", self.steps(job)["segments"]["detail"])
        self.assertTrue(SequenceEnrollment.objects.exists())
        profile = CompanyProfile.objects.get(workspace=self.workspace)
        self.assertEqual(profile.status, CompanyProfile.Status.READY)

    def test_no_mailbox_drafts_samples_and_waits(self):
        job = self.run_job()
        self.assertEqual(job.status, AutostartJob.Status.WAITING)
        self.assertEqual(job.blocker, AutostartJob.Blocker.MAILBOX)
        steps = self.steps(job)
        self.assertEqual(steps["send"]["status"], "blocked")
        self.assertIn("drafted", steps["emails"]["detail"])
        self.assertFalse(SequenceEnrollment.objects.exists())
        self.assertEqual(CampaignLead.objects.filter(stage="drafted").count(), 6)
        for c in job.campaigns.all():
            self.assertEqual(c.status, AutopilotCampaign.Status.DRAFT)

    def test_description_path_without_website(self):
        self.add_mailbox()
        with patch("apps.outbound.services.website.fetch_site_text") as fetch:
            job = self.run_job(website_url="", description="We sell a pipeline tool to SaaS sales teams.")
        fetch.assert_not_called()
        self.assertEqual(job.status, AutostartJob.Status.DONE)

    def test_no_credits_waits_on_credits_and_topup_resumes(self):
        self.add_mailbox()
        self.set_balance("0")
        job = self.run_job()
        self.assertEqual(job.status, AutostartJob.Status.WAITING)
        self.assertEqual(job.blocker, AutostartJob.Blocker.CREDITS)
        self.assertEqual(self.steps(job)["learn"]["status"], "blocked")
        with patch("apps.outbound.services.autostart.dispatch") as dispatch:
            with self.captureOnCommitCallbacks(execute=True):
                self.set_balance("500")
        dispatch.assert_called_once()
        job.refresh_from_db()
        self.assertEqual(job.status, AutostartJob.Status.RUNNING)

    def test_website_fetch_failure_fails_job(self):
        from apps.outbound.services.website import WebsiteFetchError

        with ExitStack() as stack:
            self.mocks(stack)
            stack.enter_context(patch(
                "apps.outbound.services.website.fetch_site_text", side_effect=WebsiteFetchError("Site unreachable.")
            ))
            with self.captureOnCommitCallbacks(execute=False):
                job = autostart.start(self.workspace, user=self.user, website_url="https://seller.com")
            autostart.run(job.id)
        job.refresh_from_db()
        self.assertEqual(job.status, AutostartJob.Status.FAILED)
        self.assertEqual(job.error, "Site unreachable.")
        self.assertEqual(self.steps(job)["learn"]["status"], "failed")


class UnblockTests(AutostartBase):
    def test_connecting_a_mailbox_activates_waiting_campaigns(self):
        job = self.run_job()
        self.assertEqual(job.blocker, AutostartJob.Blocker.MAILBOX)
        with patch("apps.outbound.tasks.run_autopilot_campaign.delay") as delay:
            with self.captureOnCommitCallbacks(execute=True):
                mailbox = self.add_mailbox()
        self.assertEqual(delay.call_count, 3)
        job.refresh_from_db()
        self.assertEqual(job.status, AutostartJob.Status.DONE)
        for c in job.campaigns.all():
            self.assertEqual(c.status, AutopilotCampaign.Status.ACTIVE)
            self.assertIn(mailbox, c.mailboxes.all())
            self.assertEqual(c.email_sequence.sender_connection_id, mailbox.id)

    def test_routine_mailbox_save_does_nothing_when_nothing_waits(self):
        mailbox = self.add_mailbox()
        with patch("apps.outbound.services.autostart.on_mailbox_ready") as ready:
            with self.captureOnCommitCallbacks(execute=True):
                mailbox.save()
        ready.assert_not_called()

    def test_credit_paused_campaign_resumes_on_topup(self):
        self.add_mailbox()
        job = self.run_job()
        campaign = job.campaigns.first()
        autopilot.pause(campaign, autopilot.PAUSE_OUT_OF_CREDITS)
        with patch("apps.outbound.tasks.run_autopilot_campaign.delay") as delay:
            with self.captureOnCommitCallbacks(execute=True):
                self.set_balance("900")
        campaign.refresh_from_db()
        self.assertEqual(campaign.status, AutopilotCampaign.Status.ACTIVE)
        delay.assert_called()


class CapacityShareTests(AutostartBase):
    def test_mailbox_capacity_split_by_weight(self):
        mailbox = self.add_mailbox()
        job = self.run_job()
        a, b, c = job.campaigns.all()
        # 30/day shared by three equal campaigns, 2 steps each -> 5 new/day each.
        self.assertEqual(autopilot.daily_new_lead_capacity(a), 5)
        a.capacity_weight = Decimal("2")
        a.save()
        # a: 30 * 2/4 = 15 -> 7 ; b: 30 * 1/4 = 7.5 -> 3
        self.assertEqual(autopilot.daily_new_lead_capacity(a), 7)
        self.assertEqual(autopilot.daily_new_lead_capacity(b), 3)
        total_sends = sum(autopilot.mailbox_share(x, mailbox) for x in (a, b, c))
        self.assertLessEqual(total_sends, mailbox.effective_daily_limit)


class OptimizerTests(AutostartBase):
    def setUp(self):
        super().setUp()
        self.add_mailbox()
        self.job = self.run_job()
        self.a, self.b, self.c = sorted(self.job.campaigns.all(), key=lambda c: c.name)

    def rebalance(self, stats):
        with patch("apps.outbound.services.optimizer.segment_stats", side_effect=lambda c: stats[c.id]):
            return optimizer.rebalance_workspace(self.workspace.id)

    def test_classification_and_weights(self):
        S = optimizer.SegmentStats
        self.rebalance({
            self.a.id: S(sent=100, replies=6, positive=4),
            self.b.id: S(sent=100, replies=2, positive=0),
            self.c.id: S(sent=10),
        })
        for c in (self.a, self.b, self.c):
            c.refresh_from_db()
        self.assertEqual(self.a.performance, Perf.SCALING)
        self.assertEqual(self.a.capacity_weight, Decimal("2"))
        self.assertEqual(self.b.performance, Perf.WORKING)
        self.assertEqual(self.c.performance, Perf.LEARNING)

    def test_dead_segment_is_paused_when_another_works(self):
        S = optimizer.SegmentStats
        self.rebalance({
            self.a.id: S(sent=200, replies=0, positive=0),
            self.b.id: S(sent=100, replies=3, positive=1),
            self.c.id: S(sent=90, replies=1, positive=0),
        })
        for c in (self.a, self.b, self.c):
            c.refresh_from_db()
        self.assertEqual(self.a.status, AutopilotCampaign.Status.PAUSED)
        self.assertTrue(self.a.pause_reason.startswith("Paused by optimizer: no replies after 200 emails"))
        self.assertEqual(self.c.performance, Perf.WORKING)  # 1/90 > 1% reply rate
        self.assertEqual(self.c.status, AutopilotCampaign.Status.ACTIVE)

    def test_not_paused_when_every_segment_is_dead(self):
        S = optimizer.SegmentStats
        self.rebalance({c.id: S(sent=200) for c in (self.a, self.b, self.c)})
        self.a.refresh_from_db()
        self.assertEqual(self.a.status, AutopilotCampaign.Status.ACTIVE)
        self.assertEqual(self.a.performance, Perf.UNDERPERFORMING)
        self.assertEqual(self.a.capacity_weight, Decimal("0.25"))

    def test_segment_stats_counts_sends_replies_and_triage(self):
        campaign = CampaignLead.objects.filter(stage="enrolled").first().campaign
        cl = campaign.campaign_leads.filter(stage="enrolled").first()
        enrollment = SequenceEnrollment.objects.get(sequence=campaign.email_sequence, lead=cl.lead)
        log = EmailSendLog.objects.create(
            workspace=self.workspace, lead=cl.lead, recipient_email=cl.lead.email,
            sequence_enrollment=enrollment, status=SendLogStatus.SENT,
        )
        reply = EmailReply.objects.create(
            workspace=self.workspace, send_log=log, sequence_enrollment=enrollment, from_email=cl.lead.email,
        )
        ReplyTriage.objects.create(workspace=self.workspace, reply=reply, campaign_lead=cl, intent="interested")
        st = optimizer.segment_stats(campaign)
        self.assertEqual((st.sent, st.replies, st.positive, st.hot), (1, 1, 1, 1))


class ExpansionTests(AutostartBase):
    def test_exhausted_autostart_campaign_expands_to_lookalike(self):
        self.add_mailbox()
        job = self.run_job()
        campaign = AutopilotCampaign.objects.get(icp__name="Sales leaders")
        campaign.icp.is_exhausted = True
        campaign.icp.save()
        with patch("apps.outbound.services.ai.expand_icp", return_value=icp_draft("Sales ops", 80, "Sales Ops")), \
                patch("apps.outbound.services.ai.write_sequence", return_value=SEQUENCE):
            new = autostart.expand_campaign(campaign)
            again = autostart.expand_campaign(campaign)
        self.assertIsNotNone(new)
        self.assertIsNone(again)  # one expansion per ICP
        self.assertEqual(new.icp.parent_id, campaign.icp_id)
        self.assertTrue(new.auto_created)
        self.assertEqual(new.status, AutopilotCampaign.Status.ACTIVE)
        self.assertIn(new, job.campaigns.all())

    def test_expansion_capped_per_root(self):
        self.add_mailbox()
        self.run_job()
        campaign = AutopilotCampaign.objects.get(icp__name="Sales leaders")
        with patch("apps.outbound.services.ai.write_sequence", return_value=SEQUENCE):
            for i in range(5):
                with patch("apps.outbound.services.ai.expand_icp", return_value=icp_draft(f"L{i}", 50)):
                    nxt = autostart.expand_campaign(campaign)
                if not nxt:
                    break
                campaign = nxt
        self.assertEqual(i, autostart.MAX_EXPANSIONS_PER_ROOT)

    def test_tick_on_exhausted_icp_calls_expansion(self):
        self.add_mailbox()
        job = self.run_job()
        campaign = job.campaigns.first()
        campaign.icp.is_exhausted = True
        campaign.icp.save()
        with patch("apps.outbound.services.autostart.expand_campaign", return_value=None) as expand:
            autopilot.run_campaign(campaign)
        expand.assert_called_once()


class ApiTests(AutostartBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound"

    def test_autostart_post_get_and_conflict(self):
        self.assertIsNone(self.client.get(f"{self.base}/autostart/").json())
        with patch("apps.outbound.services.website.block_reason", return_value=""), \
                patch("apps.outbound.api.views.block_reason", return_value=""), \
                patch("apps.outbound.services.autostart.dispatch") as dispatch:
            resp = self.client.post(f"{self.base}/autostart/", {"website_url": "seller.com"}, format="json")
            self.assertEqual(resp.status_code, 202, resp.content)
            body = resp.json()
            self.assertEqual(body["status"], "running")
            self.assertEqual([s["key"] for s in body["steps"]], ["learn", "segments", "prospects", "emails", "send"])
            dispatch.assert_called_once()
            resp = self.client.post(f"{self.base}/autostart/", {"website_url": "seller.com"}, format="json")
            self.assertEqual(resp.status_code, 409)
            resp = self.client.post(f"{self.base}/autostart/", {"website_url": "seller.com", "restart": True}, format="json")
            self.assertEqual(resp.status_code, 202)
        self.assertEqual(self.client.get(f"{self.base}/autostart/").json()["id"], resp.json()["id"])

    def test_autostart_requires_input(self):
        resp = self.client.post(f"{self.base}/autostart/", {"description": "short"}, format="json")
        self.assertEqual(resp.status_code, 400)

    def test_overview(self):
        self.run_job()
        resp = self.client.get(f"{self.base}/overview/")
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()
        self.assertEqual(data["blocker"], "mailbox")
        self.assertEqual(data["job"]["status"], "waiting")
        self.assertEqual(len(data["segments"]), 3)
        self.assertEqual(data["segments"][0]["fit_score"], 92)
        self.assertEqual(data["counts"]["prospects"], 6)
        self.assertIsNone(data["cost_per_hot_lead"])
        self.assertGreater(data["credits"]["spent_total"], 0)
        self.assertTrue(data["activity"])
        self.assertEqual(data["mailboxes_connected"], 0)

    def test_profile_exposes_reply_settings(self):
        resp = self.client.put(
            f"{self.base}/company-profile/",
            {"booking_url": "https://cal.com/seller", "reply_mode": "draft"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["reply_mode"], "draft")
