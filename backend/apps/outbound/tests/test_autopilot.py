"""Autopilot engine, credits and API tests. Apollo and Claude are mocked."""

import io
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from django.utils import timezone

from apps.billing.models import WorkspaceCreditBalance
from apps.email_campaigns.models import EmailSendLog
from apps.email_campaigns.models import (
    EmailSequence,
    MailboxConnection,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
    SequenceTriggerType,
)
from apps.leads.models import Lead
from apps.outbound.models import (
    Account,
    ApolloPersonCache,
    AutopilotCampaign,
    CampaignLead,
    CreditReservation,
    ICP,
)
from apps.outbound.services import autopilot, credits
from apps.outbound.services.ai import ApolloFilters, Exclusions, ICPDraft, Persona
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


def search_row(i, domain="acme.io"):
    return {
        "id": f"ap{i}",
        "first_name": f"Pat{i}",
        "title": "Head of Sales",
        "organization": {"name": f"Acme {i}", "primary_domain": domain},
    }


def full_person(apollo_id, *, email_status="verified"):
    i = apollo_id.removeprefix("ap")
    return {
        "id": apollo_id,
        "first_name": f"Pat{i}",
        "last_name": "Lee",
        "name": f"Pat{i} Lee",
        "title": "Head of Sales",
        "email": f"pat{i}@acme{i}.io",
        "email_status": email_status,
        "city": "Austin",
        "country": "United States",
        "organization": {
            "id": f"org{i}",
            "name": f"Acme {i}",
            "primary_domain": f"acme{i}.io",
            "industry": "Computer Software",
            "estimated_num_employees": 120,
        },
    }


@override_settings(PRODUCT_CREDITS_PRIMARY=True, OUTBOUND_MAX_LEADS_PER_TICK=25)
def fake_prospect_emails(*, profile, prospect, brief, sent=None):
    """Stand-in for Quill: emails that name the prospect and their company."""
    from apps.outbound.services.ai import ProspectEmailDraft, ProspectEmailsDraft

    first = (prospect.get("name") or "there").split(" ")[0]
    company = prospect.get("company") or "your team"
    return ProspectEmailsDraft(opener="Saw Acme is hiring SDRs.", emails=[
        ProspectEmailDraft(subject=f"{company} idea {i + 1}", body=f"Hi {first}, a note for {company} ({i + 1}).\n\n{{sender_name}}")
        for i in range(len(brief) - len(sent or []))
    ])


def fake_research(*, seller, company, url, site_text):
    """Stand-in for the website research notes."""
    from apps.outbound.services.ai import CompanyResearch

    return CompanyResearch(
        what_they_do=f"{company} sells billing software.",
        who_they_sell_to="Finance teams.",
        details=[f"{company} launched usage-based invoicing."],
        angles=["New product launch needs pipeline."],
    )


class AutopilotTestBase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="owner@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="WS", slug="ws-outbound")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin", is_active=True)
        self.set_balance("100")
        self.mailbox = MailboxConnection.objects.create(
            workspace=self.workspace,
            provider="gmail",
            email_address="sender@seller.com",
            status="connected",
            daily_send_limit=30,
        )
        self.icp = ICP.objects.create(
            workspace=self.workspace,
            name="Sales leaders",
            filters={"person_titles": ["Head of Sales"]},
            exclusions={"domains": ["seller.com"]},
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name="Autopilot seq",
            status=SequenceStatus.DRAFT,
            trigger_type=SequenceTriggerType.MANUAL_ENROLLMENT,
            require_consent=False,
            sender_connection=self.mailbox,
        )
        for order in (1, 2, 3):
            SequenceStep.objects.create(
                sequence=self.sequence, step_order=order, delay_days=0 if order == 1 else 3,
                subject="hi", body_html="<p>{personalized_line}</p>",
            )
        self.campaign = AutopilotCampaign.objects.create(
            workspace=self.workspace,
            name="Camp",
            icp=self.icp,
            status=AutopilotCampaign.Status.ACTIVE,
            mode=AutopilotCampaign.Mode.AUTOPILOT,
            email_sequence=self.sequence,
            created_by=self.user,
        )
        self.campaign.mailboxes.add(self.mailbox)

    def set_balance(self, value):
        WorkspaceCreditBalance.objects.update_or_create(
            workspace=self.workspace, defaults={"balance": Decimal(value)}
        )

    writer = staticmethod(fake_prospect_emails)

    @staticmethod
    def site(url, **kw):
        return f"[Page] {url}\nWe make billing software."

    def run_tick(self, rows, *, unlock=None):
        unlock = unlock or (lambda apollo_id, workspace_id=None: full_person(apollo_id))
        pages = [rows, []]

        def fake_page(icp, per_page=25):
            people = pages.pop(0) if pages else []
            if not people:
                icp.is_exhausted = True
                icp.save(update_fields=["is_exhausted"])
            return people

        with patch("apps.outbound.services.apollo_sourcing.fetch_next_page", side_effect=fake_page), \
                patch("apps.outbound.services.apollo_sourcing.unlock_person", side_effect=unlock), \
                patch("apps.outbound.services.ai.write_opener", return_value="Saw Acme is hiring SDRs."), \
                patch("apps.outbound.services.ai.write_prospect_emails", side_effect=self.writer), \
                patch("apps.outbound.services.website.fetch_site_text", side_effect=self.site), \
                patch("apps.outbound.services.ai.research_company", side_effect=fake_research):
            return autopilot.run_campaign(self.campaign)


class CapacityTests(AutopilotTestBase):
    def test_capacity_leaves_room_for_follow_ups(self):
        # 30 sends/day across 3 steps -> 10 new prospects/day.
        self.assertEqual(autopilot.daily_new_lead_capacity(self.campaign), 10)

    def test_quota_limited_by_credits(self):
        cpl = credits.cost_per_lead()
        self.set_balance(str(cpl * 3))
        quota, _ = autopilot.remaining_quota(self.campaign)
        self.assertEqual(quota, 3)

    def test_quota_limited_by_total_budget(self):
        self.campaign.max_total_credits = credits.cost_per_lead() * 2
        self.campaign.save()
        quota, _ = autopilot.remaining_quota(self.campaign)
        self.assertEqual(quota, 2)


class TickTests(AutopilotTestBase):
    def test_tick_unlocks_personalizes_and_enrolls(self):
        result = self.run_tick([search_row(1), search_row(2)])
        self.assertEqual(result.enrolled, 2)
        self.assertEqual(SequenceEnrollment.objects.filter(sequence=self.sequence).count(), 2)
        lead = Lead.objects.get(apollo_person_id="ap1")
        self.assertEqual(lead.source, "autopilot")
        self.assertEqual(lead.email_status, "valid")
        self.assertEqual(lead.raw_payload["outbound"]["opener"], "Saw Acme is hiring SDRs.")
        self.assertEqual(Account.objects.get(domain="acme1.io").contacts.count(), 1)
        self.sequence.refresh_from_db()
        self.assertEqual(self.sequence.status, SequenceStatus.ACTIVE)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.credits_spent, credits.cost_per_lead() * 2)
        self.assertFalse(CreditReservation.objects.filter(status="reserved").exists())

    def test_each_prospect_gets_their_own_emails(self):
        from apps.email_campaigns.services import mailbox_send
        from apps.email_campaigns.services.send_orchestrator import send_sequence_step_email
        from apps.email_campaigns.services.template_render import step_content_for_lead

        self.run_tick([search_row(1), search_row(2)])
        subjects = set()
        for n in (1, 2):
            lead = Lead.objects.get(apollo_person_id=f"ap{n}")
            steps = [step_content_for_lead(s, lead) for s in self.sequence.steps.order_by("step_order")]
            self.assertEqual(len({subj for subj, _ in steps}), 3)  # every step written, all different
            subjects.update(subj for subj, _ in steps)
            self.assertEqual(CampaignLead.objects.get(lead=lead).personalization["opener"], "Saw Acme is hiring SDRs.")
        self.assertEqual(len(subjects), 6)  # nothing shared between the two prospects

        # The email that actually goes out is the personal one.
        lead = Lead.objects.get(apollo_person_id="ap1")
        enrollment = SequenceEnrollment.objects.get(lead=lead, sequence=self.sequence)
        ok = mailbox_send.SendResult(success=True, provider_message_id="m", mime_message_id="<m@x>")
        with patch("apps.email_campaigns.services.send_orchestrator.send_via_mailbox", return_value=ok) as send:
            send_sequence_step_email(enrollment)
        sent = send.call_args.kwargs
        self.assertEqual(sent["subject"], f"{lead.company} idea 1")
        self.assertIn(f"a note for {lead.company}", sent["html"])
        self.assertNotIn("{sender_name}", sent["html"])

    def test_writing_failure_falls_back_to_the_segment_emails(self):
        from apps.email_campaigns.services.template_render import step_content_for_lead

        def broken(**kw):
            raise ValueError("bad draft")

        self.writer = broken
        result = self.run_tick([search_row(1)])
        self.assertEqual(result.enrolled, 1)
        lead = Lead.objects.get(apollo_person_id="ap1")
        self.assertNotIn("emails", lead.raw_payload["outbound"])
        step = self.sequence.steps.get(step_order=1)
        self.assertEqual(step_content_for_lead(step, lead), (step.subject, step.body_html))
        self.assertFalse(CreditReservation.objects.filter(status="reserved").exists())

    def test_excluded_domain_is_skipped_without_cost(self):
        result = self.run_tick([search_row(1, domain="seller.com")])
        self.assertEqual(result.skipped, 1)
        self.assertEqual(CampaignLead.objects.get(apollo_person_id="ap1").stage, "skipped")
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.credits_spent, 0)

    def test_unverified_email_is_skipped_after_unlock(self):
        result = self.run_tick(
            [search_row(1)],
            unlock=lambda apollo_id, workspace_id=None: full_person(apollo_id, email_status="guessed"),
        )
        self.assertEqual(result.enrolled, 0)
        cl = CampaignLead.objects.get(apollo_person_id="ap1")
        self.assertEqual(cl.stage, "skipped")
        self.assertEqual(cl.credits_spent, credits.action_cost(credits.ACTION_PROSPECT_UNLOCK))

    def test_person_without_email_is_skipped_before_unlock(self):
        row = {**search_row(1), "has_email": False}
        calls = []
        result = self.run_tick([row], unlock=lambda apollo_id, workspace_id=None: calls.append(apollo_id))
        self.assertEqual(calls, [])
        self.assertEqual(result.enrolled, 0)
        cl = CampaignLead.objects.get(apollo_person_id="ap1")
        self.assertEqual((cl.stage, cl.error), ("skipped", "No verified email."))
        self.assertEqual(cl.credits_spent, 0)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.credits_spent, 0)

    def test_search_asks_apollo_for_verified_emails_only(self):
        from apps.outbound.services import apollo_sourcing

        self.assertEqual(apollo_sourcing.search_filters(self.icp)["contact_email_status"], ["verified"])

    def test_sandbox_search_ignores_the_email_filter(self):
        from apps.outbound.services import apollo_sourcing

        with patch("apps.outbound.services.sandbox.apollo_enabled", return_value=True), \
                patch("apps.outbound.services.sandbox.search_people", return_value={"people": [], "total_entries": 0}) as search:
            apollo_sourcing.preview(self.icp)
        self.assertNotIn("contact_email_status", search.call_args.args[0])

    def test_known_person_is_not_unlocked_again(self):
        self.run_tick([search_row(1)])
        other = AutopilotCampaign.objects.create(
            workspace=self.workspace, name="Other", icp=self.icp,
            status=AutopilotCampaign.Status.ACTIVE, mode=AutopilotCampaign.Mode.AUTOPILOT,
        )
        self.icp.is_exhausted = False
        self.icp.save()
        unlock_calls = []
        self.campaign = other
        other.mailboxes.add(self.mailbox)
        self.run_tick([search_row(1)], unlock=lambda a, workspace_id=None: unlock_calls.append(a))
        self.assertEqual(unlock_calls, [])
        self.assertEqual(CampaignLead.objects.get(campaign=other).stage, "skipped")

    def test_apollo_billing_hold_keeps_person_locked_then_unlocks(self):
        from apps.outbound.services import apollo_sourcing

        def blocked(apollo_id, workspace_id=None):
            raise apollo_sourcing.ApolloUnavailable("paused", status=422, billing=True)

        result = self.run_tick([search_row(1), search_row(2)], unlock=blocked)
        self.assertEqual(result.stopped, autopilot.PAUSE_APOLLO_BILLING)
        cl = CampaignLead.objects.get(apollo_person_id="ap1")
        self.assertEqual(cl.stage, "locked")
        self.assertEqual(cl.error, autopilot.PAUSE_APOLLO_BILLING)
        # Stops at the first blocked unlock and charges nothing.
        self.assertFalse(CampaignLead.objects.filter(apollo_person_id="ap2").exists())
        self.assertFalse(CreditReservation.objects.filter(status="reserved").exists())
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.credits_spent, 0)

        # Apollo is back: the locked person is unlocked first, on the next run.
        self.icp.is_exhausted = True
        self.icp.save(update_fields=["is_exhausted"])
        result = self.run_tick([])
        cl.refresh_from_db()
        self.assertIsNotNone(cl.lead_id)
        self.assertEqual(cl.error, "")
        self.assertEqual(result.enrolled, 1)

    def test_billing_code_is_detected_on_unlock(self):
        from apps.outbound.services import apollo_sourcing

        code = "BILLING.AUTHORIZATION.PROSPECTING_PAUSED_FOR_PAYMENT"
        with patch("apps.integrations.services.apollo_service.ApolloService.match_person_params",
                   return_value=(None, 422)), \
                patch("apps.integrations.services.apollo_service.ApolloService.last_error_code",
                      return_value=code):
            with self.assertRaises(apollo_sourcing.ApolloUnavailable) as ctx:
                apollo_sourcing.unlock_person("ap-new")
        self.assertTrue(ctx.exception.billing)
        self.assertFalse(ctx.exception.forbidden)

    def test_pauses_when_credits_run_out(self):
        self.set_balance("0")
        result = self.run_tick([search_row(1)])
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.PAUSED)
        self.assertEqual(self.campaign.pause_reason, autopilot.PAUSE_OUT_OF_CREDITS)
        self.assertEqual(result.enrolled, 0)

    def test_pause_during_a_tick_stops_spending(self):
        """The user pauses while a tick is unlocking people: the rest are not paid for."""
        def unlock_then_pause(apollo_id, workspace_id=None):
            AutopilotCampaign.objects.filter(pk=self.campaign.pk).update(
                status=AutopilotCampaign.Status.PAUSED, pause_reason=autopilot.PAUSE_BY_USER
            )
            return full_person(apollo_id)

        result = self.run_tick([search_row(1), search_row(2), search_row(3)], unlock=unlock_then_pause)
        self.assertEqual(result.stopped, "paused")
        self.assertEqual(CampaignLead.objects.exclude(stage="sourced").count(), 1)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.pause_reason, autopilot.PAUSE_BY_USER)

    def test_forced_run_skips_a_user_paused_campaign(self):
        self.campaign.status = AutopilotCampaign.Status.PAUSED
        self.campaign.pause_reason = autopilot.PAUSE_BY_USER
        self.campaign.save()
        with patch("apps.outbound.services.apollo_sourcing.fetch_next_page") as fetch:
            result = autopilot.run_campaign(self.campaign, force=True)
        fetch.assert_not_called()
        self.assertEqual(result.stopped, "paused")

    def test_autostart_does_not_undo_a_user_pause(self):
        from apps.outbound.services.autostart import _activate

        stale = AutopilotCampaign.objects.get(pk=self.campaign.pk)
        AutopilotCampaign.objects.filter(pk=self.campaign.pk).update(
            status=AutopilotCampaign.Status.PAUSED, pause_reason=autopilot.PAUSE_BY_USER
        )
        _activate(stale)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AutopilotCampaign.Status.PAUSED)

    def test_review_first_holds_drafted_leads_until_approved(self):
        self.campaign.mode = AutopilotCampaign.Mode.REVIEW_FIRST
        self.campaign.review_batch_size = 2
        self.campaign.save()
        self.run_tick([search_row(1), search_row(2), search_row(3)])
        self.assertEqual(CampaignLead.objects.filter(stage="drafted").count(), 2)
        self.assertFalse(SequenceEnrollment.objects.exists())
        enrolled = autopilot.approve_review(self.campaign)
        self.assertEqual(enrolled, 2)
        self.assertEqual(CampaignLead.objects.filter(stage="enrolled").count(), 2)

    def test_no_healthy_mailbox_pauses(self):
        self.mailbox.status = "expired"
        self.mailbox.save()
        self.run_tick([search_row(1)])
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.pause_reason, autopilot.PAUSE_NO_MAILBOX)


class ReservationTests(AutopilotTestBase):
    def test_open_reservations_reduce_available_credits(self):
        self.set_balance("5")
        cost = credits.action_cost(credits.ACTION_PROSPECT_UNLOCK)
        credits.reserve(self.workspace.id, credits.ACTION_PROSPECT_UNLOCK)
        self.assertEqual(credits.available_credits(self.workspace.id), Decimal("5") - cost)

    def test_reserve_refuses_when_short(self):
        self.set_balance("0")
        with self.assertRaises(credits.InsufficientCredits):
            credits.reserve(self.workspace.id, credits.ACTION_PROSPECT_UNLOCK)


class ApolloCacheTests(TestCase):
    def test_cached_person_is_not_fetched_again(self):
        from apps.outbound.services import apollo_sourcing

        ApolloPersonCache.objects.create(apollo_id="ap9", data={"id": "ap9", "email": "x@y.io"})
        with patch("apps.integrations.services.apollo_service.ApolloService.match_person_params") as match:
            person = apollo_sourcing.unlock_person("ap9")
        match.assert_not_called()
        self.assertEqual(person["email"], "x@y.io")


class ApiTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound"

    def test_icp_crud_and_from_text(self):
        resp = self.client.post(f"{self.base}/icps/", {
            "name": "CFOs", "filters": {"person_titles": ["CFO", " CFO "], "junk": ["x"]},
        }, format="json")
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual(resp.json()["filters"], {"person_titles": ["CFO"]})
        draft = ICPDraft(
            name="Fintech VPs", description="d", filters=ApolloFilters(person_titles=["VP Sales"]),
            persona=Persona(pains=["p"], angle="a"), exclusions=Exclusions(),
        )
        with patch("apps.outbound.services.ai.icp_from_text", return_value=draft):
            resp = self.client.post(f"{self.base}/icps/from-text/", {"text": "VPs at fintechs"}, format="json")
        self.assertEqual(resp.json()["filters"]["person_titles"], ["VP Sales"])

    def test_campaign_list_detail_and_pause(self):
        resp = self.client.get(f"{self.base}/campaigns/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()[0]["stats"]["sourced"], 0)
        resp = self.client.post(f"{self.base}/campaigns/{self.campaign.id}/pause/")
        self.assertEqual(resp.json()["status"], "paused")
        resp = self.client.get(f"{self.base}/campaigns/{self.campaign.id}/estimate/")
        self.assertEqual(resp.json()["daily_capacity"], 10)

    def test_campaign_list_reports_source_website(self):
        from apps.outbound.models import AutostartJob

        manual = AutopilotCampaign.objects.create(workspace=self.workspace, name="By hand", icp=self.icp)
        job = AutostartJob.objects.create(workspace=self.workspace, website_url="https://acme.io/")
        job.campaigns.add(self.campaign)
        rows = {r["id"]: r for r in self.client.get(f"{self.base}/campaigns/").json()}
        self.assertEqual(rows[str(self.campaign.id)]["source_website"], "https://acme.io/")
        self.assertEqual(rows[str(manual.id)]["source_website"], "")

    def test_suggested_segment_keeps_its_website(self):
        from importlib import import_module

        from django.apps import apps as django_apps

        from apps.outbound.models import CompanyProfile
        from apps.outbound.services.campaign_builder import _suggested_from

        CompanyProfile.objects.update_or_create(workspace=self.workspace, defaults={"website_url": "https://gtmverse.com/"})
        self.icp.source = ICP.Source.WEBSITE_AI
        self.icp.save(update_fields=["source"])
        self.assertEqual(_suggested_from(self.workspace, self.icp), "https://gtmverse.com/")

        # Segments created before the field existed are filled in by the migration.
        manual_icp = ICP.objects.create(workspace=self.workspace, name="Typed in", source=ICP.Source.USER)
        manual = AutopilotCampaign.objects.create(workspace=self.workspace, name="By hand", icp=manual_icp)
        backfill = import_module("apps.outbound.migrations.0006_campaign_source_website").backfill_source_website
        backfill(django_apps, None)
        self.campaign.refresh_from_db()
        manual.refresh_from_db()
        self.assertEqual(self.campaign.source_website, "https://gtmverse.com/")
        self.assertEqual(manual.source_website, "")
        rows = {r["id"]: r for r in self.client.get(f"{self.base}/campaigns/").json()}
        self.assertEqual(rows[str(self.campaign.id)]["source_website"], "https://gtmverse.com/")

    def test_other_workspace_cannot_read_campaign(self):
        stranger = User.objects.create_user(email="x@test.com", password="secret123")
        self.client.force_authenticate(stranger)
        resp = self.client.get(f"{self.base}/campaigns/{self.campaign.id}/")
        self.assertIn(resp.status_code, (403, 404))

    def test_analyze_rejects_private_targets(self):
        resp = self.client.post(f"{self.base}/company-profile/analyze/", {"website_url": "http://127.0.0.1"}, format="json")
        self.assertEqual(resp.status_code, 400)


class RewriteCommandTests(AutopilotTestBase):
    def test_rewrites_only_unsent_steps_and_shows_quill_what_was_sent(self):
        from django.core.management import call_command

        from apps.email_campaigns.services.template_render import step_content_for_lead

        def off(**kw):
            raise ValueError("off")

        self.writer = off  # enrol with the shared emails
        self.run_tick([search_row(1)])
        lead = Lead.objects.get(apollo_person_id="ap1")
        enrollment = SequenceEnrollment.objects.get(lead=lead)
        step1 = self.sequence.steps.get(step_order=1)
        EmailSendLog.objects.create(
            workspace=self.workspace, lead=lead, recipient_email=lead.email, sequence_enrollment=enrollment,
            sequence_step=step1, mailbox_connection=self.mailbox, status="sent", sent_at=timezone.now(),
        )
        seen = {}

        def writer(**kw):
            seen.update(kw)
            return fake_prospect_emails(**kw)

        with patch("apps.outbound.services.ai.write_prospect_emails", side_effect=writer):
            call_command("rewrite_prospect_emails", stdout=io.StringIO())
        lead.refresh_from_db()
        self.assertEqual(len(seen["sent"]), 1)  # Quill saw the email already sent
        self.assertEqual(step_content_for_lead(step1, lead), (step1.subject, step1.body_html))  # unchanged
        step2 = self.sequence.steps.get(step_order=2)
        self.assertEqual(step_content_for_lead(step2, lead)[0], "Acme 1 idea 1")
        # Running again leaves them alone.
        out = io.StringIO()
        call_command("rewrite_prospect_emails", stdout=out)
        self.assertIn("already_personal 1", out.getvalue())



class SiteIconsApiTests(AutopilotTestBase):
    def test_only_the_workspaces_own_sites(self):
        self.campaign.source_website = "https://www.Acme.io/pricing"
        self.campaign.save(update_fields=["source_website"])
        client = APIClient()
        client.force_authenticate(self.user)
        with patch("apps.outbound.services.website.site_icons", return_value={"acme.io": "https://acme.io/i.png"}) as icons:
            resp = client.get(f"/api/v1/{self.workspace.id}/outbound/site-icons/")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["icons"], {"acme.io": "https://acme.io/i.png"})
        icons.assert_called_once_with(["acme.io"])


class ManualModeTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.campaign.mode = AutopilotCampaign.Mode.MANUAL
        self.campaign.save()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}"

    def test_creating_a_manual_segment_writes_no_sequence(self):
        plan = [{"channel": "email", "action": "email", "wait_days": d} for d in (0, 2, 5)]
        with patch("apps.outbound.services.ai.write_sequence", side_effect=AssertionError("no AI")), \
                patch("apps.outbound.services.campaign_builder.write_plan_copy", side_effect=AssertionError("no AI")):
            resp = self.client.post(f"/api/v1/{self.workspace.id}/outbound/campaigns/auto-create/",
                                    {"icp_id": str(self.icp.id), "mode": "manual", "draft": True, "channel_steps": plan}, format="json")
        self.assertEqual(resp.status_code, 201, resp.content)
        new = AutopilotCampaign.objects.get(pk=resp.json()["id"])
        steps = list(new.email_sequence.steps.order_by("step_order"))
        self.assertEqual([(s.subject, s.body_html, s.delay_days) for s in steps], [("", "", 0), ("", "", 2), ("", "", 5)])
        # Timing can still change; leaving manual needs words first.
        url = f"/api/v1/{self.workspace.id}/outbound/campaigns/{new.id}/"
        plan[1]["wait_days"] = 3
        self.assertEqual(self.client.put(url + "sequence/", {"channel_steps": plan}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, {"mode": "autopilot"}, format="json").status_code, 409)

    def test_manual_finds_people_but_writes_and_sends_nothing(self):
        def never(**kw):
            raise AssertionError("Quill must not write in manual mode")

        self.writer = never
        result = self.run_tick([search_row(1), search_row(2)])
        self.assertEqual(result.enrolled, 0)
        self.assertEqual(CampaignLead.objects.filter(stage="drafted").count(), 2)
        self.assertFalse(SequenceEnrollment.objects.exists())
        self.assertFalse(CreditReservation.objects.filter(action=credits.ACTION_AI_PERSONALIZE).exists())

    def test_write_and_send_one_person(self):
        self.run_tick([search_row(1)])
        drafts = self.client.get(f"{self.base}/drafts/").json()["drafts"]
        self.assertEqual(len(drafts), 1)
        self.assertEqual([e["step"] for e in drafts[0]["emails"]], [1, 2, 3])

        url = f"{self.base}/drafts/{drafts[0]['id']}/"
        emails = [{"step": i, "subject": f"my subject {i}", "body": f"Hi {{lead_first_name}}, note {i}."} for i in (1, 2)]
        resp = self.client.post(url, {"emails": emails, "send": True}, format="json")
        self.assertEqual(resp.status_code, 400)  # step 3 is missing

        emails.append({"step": 3, "subject": "my subject 3", "body": "Last note."})
        resp = self.client.post(url, {"emails": emails, "send": True}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["stage"], "enrolled")
        lead = CampaignLead.objects.get(pk=drafts[0]["id"]).lead
        steps = lead.raw_payload["outbound"]["emails"]["steps"]
        self.assertEqual(steps["1"]["subject"], "my subject 1")
        self.assertFalse(self.client.get(f"{self.base}/drafts/").json()["drafts"])

    def test_approve_is_refused(self):
        resp = self.client.post(f"{self.base}/approve/")
        self.assertEqual(resp.status_code, 409)


class ToneTests(AutopilotTestBase):
    def test_segment_tone_reaches_quill(self):
        self.campaign.tone = "Playful, short sentences"
        self.campaign.save()
        seen = {}

        def writer(**kw):
            seen["tone"] = kw["profile"].get("tone")
            return fake_prospect_emails(**kw)

        self.writer = writer
        self.run_tick([search_row(1)])
        self.assertEqual(seen["tone"], "Playful, short sentences")


class SequenceEditTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.url = f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}/sequence/"

    def _steps(self):
        return self.client.get(self.url).json()["steps"]

    def test_read_and_edit_words_and_waits(self):
        steps = self._steps()
        self.assertEqual([s["action"] for s in steps], ["email", "email", "email"])
        steps[0]["subject"], steps[0]["body"] = "new subject", "Hi {lead_first_name},\n\nNew body."
        steps[1]["wait_days"] = 5
        resp = self.client.put(self.url, {"channel_steps": steps}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        first, second = self.sequence.steps.order_by("step_order")[:2]
        self.assertEqual(first.subject, "new subject")
        self.assertIn("<p>New body.</p>", first.body_html)
        self.assertEqual(second.delay_days, 5)

    def test_steps_are_fixed_once_people_are_in(self):
        self.run_tick([search_row(1)])
        steps = self._steps()
        resp = self.client.put(self.url, {"channel_steps": steps[:2]}, format="json")
        self.assertEqual(resp.status_code, 400)
        self.assertTrue(self.client.get(self.url).json()["locked"])

    def test_new_segment_on_an_old_audience_keeps_its_website(self):
        from apps.outbound.models import ICP, CompanyProfile

        self.icp.source = ICP.Source.WEBSITE_AI
        self.icp.save(update_fields=["source"])
        self.campaign.source_website = "https://qrboomi.com"
        self.campaign.save(update_fields=["source_website"])
        CompanyProfile.objects.update_or_create(workspace=self.workspace, defaults={"website_url": "https://pana.space"})
        with patch("apps.outbound.services.ai.write_sequence") as write:
            from apps.outbound.services.ai import SequenceDraft, SequenceStepDraft

            write.return_value = SequenceDraft(steps=[SequenceStepDraft(delay_days=0, subject="s", body="b")] * 3)
            resp = self.client.post(f"/api/v1/{self.workspace.id}/outbound/campaigns/auto-create/",
                                    {"icp_id": str(self.icp.id), "mode": "autopilot", "draft": True}, format="json")
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual(resp.json()["source_website"], "https://qrboomi.com")

    def test_your_own_audience_goes_under_your_website(self):
        from apps.outbound.models import ICP, CompanyProfile
        from apps.outbound.services.campaign_builder import _suggested_from

        CompanyProfile.objects.update_or_create(workspace=self.workspace, defaults={"website_url": "https://pana.space"})
        mine = ICP.objects.create(workspace=self.workspace, name="UAE SaaS heads", source=ICP.Source.USER)
        self.assertEqual(_suggested_from(self.workspace, mine), "https://pana.space")
        event = ICP.objects.create(workspace=self.workspace, name="At SaaStr", source=ICP.Source.EVENT)
        self.assertEqual(_suggested_from(self.workspace, event), "")

    def test_a_people_search_is_a_segment_of_its_own(self):
        from apps.outbound.models import ICP, CompanyProfile
        from apps.outbound.services.campaign_builder import _suggested_from

        CompanyProfile.objects.update_or_create(workspace=self.workspace, defaults={"website_url": "https://kiplingsecure.ai"})
        resp = self.client.post(
            f"/api/v1/{self.workspace.id}/outbound/icps/",
            {"name": "Heads of Sales in the US", "filters": {"person_titles": ["Head of Sales"]}, "source": "search"},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        icp = ICP.objects.get(id=resp.json()["id"])
        self.assertEqual(icp.source, ICP.Source.SEARCH)
        self.assertEqual(_suggested_from(self.workspace, icp), "")
        # Emailed for one of your websites: it goes under that site, and writes as its company.
        from apps.outbound.models import AutostartJob
        from apps.outbound.services.campaign_builder import seller_profile

        AutostartJob.objects.create(
            workspace=self.workspace, website_url="https://gtmverse.com",
            company={"company_name": "GTMVerse", "summary": "Outbound for founders", "offering": "AI SDR"},
        )
        resp = self.client.patch(
            f"/api/v1/{self.workspace.id}/outbound/icps/{icp.id}/", {"seller_website": "https://gtmverse.com"}, format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        icp.refresh_from_db()
        self.assertEqual(_suggested_from(self.workspace, icp), "https://gtmverse.com")
        self.assertEqual(seller_profile(self.workspace, icp)["company_name"], "GTMVerse")
        # None picked: the workspace's own company.
        self.assertEqual(seller_profile(self.workspace, None), seller_profile(self.workspace, ICP(workspace=self.workspace)))
        # Any other source asked for still saves as the user's own.
        resp = self.client.post(f"/api/v1/{self.workspace.id}/outbound/icps/", {"name": "x", "source": "website_ai"}, format="json")
        self.assertEqual(ICP.objects.get(id=resp.json()["id"]).source, ICP.Source.USER)

    def test_draft_needs_no_mailbox(self):
        with patch("apps.outbound.services.ai.write_sequence") as write:
            from apps.outbound.services.ai import SequenceDraft, SequenceStepDraft

            write.return_value = SequenceDraft(steps=[SequenceStepDraft(delay_days=0, subject="s", body="b")] * 3)
            base = f"/api/v1/{self.workspace.id}/outbound/campaigns/auto-create/"
            resp = self.client.post(base, {"icp_id": str(self.icp.id), "mailbox_ids": [], "mode": "autopilot"}, format="json")
            self.assertEqual(resp.status_code, 400)
            resp = self.client.post(base, {"icp_id": str(self.icp.id), "mailbox_ids": [], "mode": "autopilot", "draft": True}, format="json")
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual(resp.json()["status"], "draft")

        # Finish it from the draft screen: launch waits for a mailbox, then goes.
        cid = resp.json()["id"]
        url = f"/api/v1/{self.workspace.id}/outbound/campaigns/{cid}/"
        with patch("apps.outbound.tasks.run_autopilot_campaign.delay"):
            self.assertEqual(self.client.post(url + "launch/").status_code, 409)
            resp = self.client.patch(url, {"mailbox_ids": [str(self.mailbox.id)]}, format="json")
            self.assertEqual(resp.json()["mailbox_ids"], [str(self.mailbox.id)])
            resp = self.client.post(url + "launch/")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["status"], "active")
