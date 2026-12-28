"""Do-not-contact list and unsubscribe tracking for autopilot segments."""

from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from apps.email_campaigns.models import (
    EmailExclusion,
    EmailSendLog,
    EmailUnsubscribe,
    EnrollmentStatus,
    SendLogStatus,
    SequenceEnrollment,
)
from apps.email_campaigns.services.analytics import build_sequence_analytics
from apps.email_campaigns.services.enrollment import enroll_lead_in_sequence
from apps.email_campaigns.services.unsubscribe import (
    build_unsubscribe_token,
    build_unsubscribe_url,
    is_excluded,
    record_unsubscribe,
)
from apps.leads.models import Lead
from apps.outbound.models import CampaignLead
from apps.outbound.services import autopilot, exclusions
from apps.outbound.tests.test_autopilot import AutopilotTestBase, search_row


class ParseListTests(AutopilotTestBase):
    def test_people_rows_exclude_the_person_not_their_company(self):
        parsed = exclusions.parse_list(
            "name,email,website\nPat,Pat@Acme.io,acme.io\nSam,\"Sam Lee <sam@beta.co>\",https://beta.co\n"
        )
        self.assertEqual(parsed.emails, ["pat@acme.io", "sam@beta.co"])
        self.assertEqual(parsed.domains, [])

    def test_company_rows_exclude_the_domain(self):
        parsed = exclusions.parse_list("company,website\nAcme,https://www.Acme.io/about\nRival,rival.com\nNo site,\n")
        self.assertEqual(parsed.domains, ["acme.io", "rival.com"])
        self.assertEqual(parsed.unreadable, 1)

    def test_pasted_list_and_personal_domains(self):
        parsed = exclusions.parse_list("a@x.io b@y.io\ngmail.com\nrival.com")
        self.assertEqual(parsed.emails, ["a@x.io", "b@y.io"])
        self.assertEqual(parsed.domains, ["rival.com"])
        self.assertEqual(parsed.personal_domains, ["gmail.com"])

    def test_domain_covers_subdomains(self):
        EmailExclusion.objects.create(workspace=self.workspace, kind="domain", value="acme.io")
        self.assertTrue(is_excluded(self.workspace.id, "pat@eu.acme.io"))
        self.assertTrue(is_excluded(self.workspace.id, domain="acme.io"))
        self.assertFalse(is_excluded(self.workspace.id, "pat@notacme.io"))


class ExcludeProspectsTests(AutopilotTestBase):
    def test_adding_a_list_stops_prospects_already_in_a_segment(self):
        self.run_tick([search_row(1), search_row(2)])
        result = exclusions.add(self.workspace.id, exclusions.parse_list("pat1@acme1.io"))
        self.assertEqual((result["added"], result["stopped_prospects"]), (1, 1))
        cl = CampaignLead.objects.get(apollo_person_id="ap1")
        self.assertEqual(cl.stage, "excluded")
        enrollment = SequenceEnrollment.objects.get(lead=cl.lead)
        self.assertEqual((enrollment.status, enrollment.next_send_at), (EnrollmentStatus.REMOVED, None))
        # The other prospect keeps going.
        self.assertEqual(CampaignLead.objects.get(apollo_person_id="ap2").stage, "enrolled")
        # And they can't be put back in.
        self.assertIsNone(enroll_lead_in_sequence(self.sequence, cl.lead, force=True))

    def test_preview_changes_nothing(self):
        self.run_tick([search_row(1)])
        info = exclusions.preview(self.workspace.id, exclusions.parse_list("acme1.io"))
        self.assertEqual((info["new"], info["matched_prospects"]), (1, 1))
        self.assertFalse(EmailExclusion.objects.exists())
        self.assertEqual(CampaignLead.objects.get(apollo_person_id="ap1").stage, "enrolled")

    def test_scout_skips_excluded_company_before_paying(self):
        EmailExclusion.objects.create(workspace=self.workspace, kind="domain", value="rival.com")
        calls = []
        self.run_tick([search_row(1, domain="rival.com")], unlock=lambda apollo_id, workspace_id=None: calls.append(1))
        self.assertEqual(calls, [])
        cl = CampaignLead.objects.get(apollo_person_id="ap1")
        self.assertEqual((cl.stage, cl.credits_spent), ("excluded", 0))

    def test_excluded_email_found_on_unlock_is_not_written_for(self):
        EmailExclusion.objects.create(workspace=self.workspace, kind="email", value="pat1@acme1.io")
        result = self.run_tick([search_row(1)])
        self.assertEqual(result.enrolled, 0)
        cl = CampaignLead.objects.get(apollo_person_id="ap1")
        self.assertEqual(cl.stage, "excluded")
        self.assertFalse(cl.personalization)

    def test_previously_unsubscribed_person_is_not_emailed(self):
        EmailUnsubscribe.objects.create(workspace=self.workspace, email="pat1@acme1.io")
        result = self.run_tick([search_row(1)])
        self.assertEqual(result.enrolled, 0)
        self.assertEqual(CampaignLead.objects.get(apollo_person_id="ap1").stage, "skipped")


class UnsubscribeTrackingTests(AutopilotTestBase):
    def sent_log(self, lead, step_order=1):
        enrollment = SequenceEnrollment.objects.get(lead=lead, sequence=self.sequence)
        return EmailSendLog.objects.create(
            workspace=self.workspace, lead=lead, recipient_email=lead.email,
            sequence_enrollment=enrollment, sequence_step=self.sequence.steps.get(step_order=step_order),
            status=SendLogStatus.SENT, sent_at=timezone.now(), tracking_token=f"tok{step_order}{lead.pk}"[:60],
        )

    def test_link_records_the_email_and_marks_the_prospect(self):
        self.run_tick([search_row(1)])
        lead = Lead.objects.get(apollo_person_id="ap1")
        log = self.sent_log(lead, step_order=2)
        record_unsubscribe(self.workspace.id, "PAT1@acme1.io", tracking_token=log.tracking_token)

        unsub = EmailUnsubscribe.objects.get(workspace=self.workspace)
        self.assertEqual(unsub.send_log_id, log.id)
        log.refresh_from_db()
        self.assertIsNotNone(log.unsubscribed_at)
        self.assertEqual(CampaignLead.objects.get(apollo_person_id="ap1").stage, "unsubscribed")
        self.assertEqual(SequenceEnrollment.objects.get(lead=lead).status, EnrollmentStatus.UNSUBSCRIBED)

        analytics = build_sequence_analytics(self.sequence)
        self.assertEqual(analytics["sends"]["unsubscribed"], 1)
        self.assertEqual({s["step_order"]: s["unsubscribed"] for s in analytics["steps"]}, {1: 0, 2: 1, 3: 0})
        self.assertEqual(autopilot.campaign_stats(self.campaign)["unsubscribed"], 1)

    def test_public_link_carries_the_send(self):
        self.run_tick([search_row(1)])
        lead = Lead.objects.get(apollo_person_id="ap1")
        log = self.sent_log(lead)
        url = build_unsubscribe_url(self.workspace.id, lead.email, tracking_token=log.tracking_token)
        self.assertIn(f"t={log.tracking_token}", url)
        token = build_unsubscribe_token(self.workspace.id, lead.email)
        res = self.client.post(
            f"/api/v1/unsubscribe/{self.workspace.id}/{token}/?email={lead.email}&t={log.tracking_token}"
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(EmailUnsubscribe.objects.get().send_log_id, log.id)

    def test_without_token_it_falls_back_to_the_last_email(self):
        self.run_tick([search_row(1)])
        lead = Lead.objects.get(apollo_person_id="ap1")
        log = self.sent_log(lead)
        record_unsubscribe(self.workspace.id, lead.email)
        self.assertEqual(EmailUnsubscribe.objects.get().send_log_id, log.id)

    def test_sync_moves_old_finished_unsubscribes(self):
        self.run_tick([search_row(1)])
        lead = Lead.objects.get(apollo_person_id="ap1")
        SequenceEnrollment.objects.filter(lead=lead).update(status=EnrollmentStatus.UNSUBSCRIBED)
        CampaignLead.objects.filter(lead=lead).update(stage="finished")
        autopilot.sync_stages(self.campaign)
        self.assertEqual(CampaignLead.objects.get(lead=lead).stage, "unsubscribed")


class ExclusionApiTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound"

    def test_upload_preview_then_save_then_remove(self):
        self.run_tick([search_row(1)])
        upload = lambda: SimpleUploadedFile("customers.csv", b"email\npat1@acme1.io\nnew@x.io\n", "text/csv")  # noqa: E731
        res = self.api.post(f"{self.base}/exclusions/", {"file": upload(), "dry_run": "1"}, format="multipart")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.json()["new"], res.json()["matched_prospects"]), (2, 1))
        self.assertFalse(EmailExclusion.objects.exists())

        res = self.api.post(f"{self.base}/exclusions/", {"file": upload()}, format="multipart")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.json()["added"], res.json()["stopped_prospects"]), (2, 1))
        self.assertEqual(EmailExclusion.objects.get(value="new@x.io").list_name, "customers.csv")

        listing = self.api.get(f"{self.base}/exclusions/?kind=email").json()
        self.assertEqual(listing["count"], 2)
        self.assertEqual(listing["summary"]["emails"], 2)
        self.assertEqual(listing["summary"]["excluded_prospects"], 1)

        ids = [listing["results"][0]["id"]]
        res = self.api.delete(f"{self.base}/exclusions/", {"ids": ids}, format="json")
        self.assertEqual(res.json()["removed"], 1)

    def test_paste_with_nothing_usable(self):
        res = self.api.post(f"{self.base}/exclusions/", {"text": "gmail.com"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("Personal email domains", res.json()["error"])

    def test_unsubscribes_list_shows_segment_and_step(self):
        self.run_tick([search_row(1)])
        lead = Lead.objects.get(apollo_person_id="ap1")
        enrollment = SequenceEnrollment.objects.get(lead=lead)
        log = EmailSendLog.objects.create(
            workspace=self.workspace, lead=lead, recipient_email=lead.email, sequence_enrollment=enrollment,
            sequence_step=self.sequence.steps.get(step_order=1), status=SendLogStatus.SENT,
            sent_at=timezone.now(), tracking_token="tok-api",
        )
        record_unsubscribe(self.workspace.id, lead.email, tracking_token=log.tracking_token)
        data = self.api.get(f"{self.base}/unsubscribes/").json()
        row = data["results"][0]
        self.assertEqual(row["email"], lead.email)
        self.assertEqual(row["segment"]["id"], str(self.campaign.id))
        self.assertEqual(row["step_order"], 1)
        self.assertEqual(row["company"], lead.company)
        self.assertEqual(data["summary"]["unsubscribed"], 1)
