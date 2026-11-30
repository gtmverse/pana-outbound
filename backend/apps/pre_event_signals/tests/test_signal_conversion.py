"""Smoke tests for pre-event signal → lead conversion."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.pre_event_signals.models import PreEventSignalConfig, SocialSignal
from apps.pre_event_signals.services.signal_conversion import (
    bulk_approve,
    convert_signal_to_lead,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SignalConversionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="signals@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Signals WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        PreEventSignalConfig.objects.create(
            event=self.event,
            workspace=self.workspace,
        )
        self.signal = SocialSignal.objects.create(
            event=self.event,
            workspace=self.workspace,
            platform=SocialSignal.Platform.LINKEDIN,
            signal_type=SocialSignal.SignalType.HASHTAG_POST,
            social_handle="janesmith",
            social_name="Jane Smith",
            social_profile_url="https://www.linkedin.com/in/janesmith",
            social_headline="VP Sales @ Acme",
            post_url="https://www.linkedin.com/posts/janesmith-activity-123",
            post_content="Excited about cybersecurity trends at the summit!" * 20,
            signal_date="2026-05-15T12:00:00Z",
            engagement_count=42,
            signal_score=72,
            icp_score=80,
            icp_match_status="strong",
            review_status=SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW,
            enrichment_data={
                "status": "completed",
                "email": "jane@acme.com",
                "company": "Acme",
                "industry": "Software",
                "employee_count": 250,
                "company_size": "mid_market",
                "annual_revenue": "10m_50m",
                "website": "https://acme.com",
                "result_tag": "full_profile",
            },
        )

    @patch("apps.pre_event_signals.tasks.enrich_signal_lead")
    def test_convert_creates_lead_and_approves_signal(self, mock_enrich):
        lead = convert_signal_to_lead(
            self.signal,
            self.workspace,
            self.event,
            self.user,
            trigger_enrichment=False,
        )

        self.signal.refresh_from_db()
        self.assertEqual(self.signal.lead_id, lead.id)
        self.assertEqual(self.signal.review_status, SocialSignal.ReviewStatus.APPROVED)
        self.assertEqual(lead.source, "pre_event_signal")
        self.assertEqual(lead.email, "jane@acme.com")
        self.assertEqual(lead.company, "Acme")
        self.assertIsNotNone(lead.icp_match_score)
        self.assertIsNotNone(lead.ai_lead_score)
        self.assertEqual(lead.lead_score, lead.ai_lead_score)
        self.assertEqual(lead.industry, "Software")
        self.assertEqual(lead.employee_count, 250)
        self.assertEqual(lead.company_size, "mid_market")
        self.assertEqual(lead.annual_revenue, "10m_50m")
        self.assertEqual(lead.website, "https://acme.com")
        self.assertEqual(lead.linkedin_url, "https://www.linkedin.com/in/janesmith")
        self.assertEqual(lead.person.linkedin_url, "https://www.linkedin.com/in/janesmith")
        self.assertIn("Pre-event signals section", lead.notes)
        self.assertNotIn("…", lead.notes)
        payload = lead.raw_payload or {}
        self.assertEqual(payload.get("pre_event_signal_id"), str(self.signal.id))
        context = payload.get("pre_event_context") or {}
        self.assertEqual(context.get("post_content"), self.signal.post_content)
        self.assertEqual(context.get("post_url"), self.signal.post_url)
        self.assertEqual(context.get("engagement_count"), 42)
        self.assertEqual(len(payload.get("pre_event_signals") or []), 1)
        mock_enrich.delay.assert_not_called()

    @patch("apps.pre_event_signals.tasks.enrich_signal_lead")
    def test_duplicate_convert_returns_same_lead(self, mock_enrich):
        first = convert_signal_to_lead(
            self.signal, self.workspace, self.event, self.user, trigger_enrichment=False
        )
        second = convert_signal_to_lead(
            self.signal, self.workspace, self.event, self.user, trigger_enrichment=False
        )

        self.assertEqual(first.id, second.id)
        self.assertEqual(Lead.objects.filter(event=self.event).count(), 1)

    @patch("apps.pre_event_signals.tasks.enrich_signal_lead")
    def test_bulk_approve_skips_low_score_and_already_approved(self, mock_enrich):
        low = SocialSignal.objects.create(
            event=self.event,
            workspace=self.workspace,
            platform=SocialSignal.Platform.LINKEDIN,
            signal_type=SocialSignal.SignalType.LIKE,
            social_handle="lowscore",
            social_name="Low Score",
            social_profile_url="https://www.linkedin.com/in/lowscore",
            signal_date="2026-05-15T12:00:00Z",
            signal_score=40,
            review_status=SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW,
            enrichment_data={"status": "completed"},
        )
        approved = SocialSignal.objects.create(
            event=self.event,
            workspace=self.workspace,
            platform=SocialSignal.Platform.LINKEDIN,
            signal_type=SocialSignal.SignalType.COMMENT,
            social_handle="done",
            social_name="Already Done",
            social_profile_url="https://www.linkedin.com/in/done",
            signal_date="2026-05-15T12:00:00Z",
            signal_score=80,
            review_status=SocialSignal.ReviewStatus.APPROVED,
        )

        count = bulk_approve(
            self.event,
            self.workspace,
            self.user,
            min_score=60,
        )

        self.assertEqual(count, 1)
        low.refresh_from_db()
        approved.refresh_from_db()
        self.assertEqual(low.review_status, SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW)
        self.assertEqual(approved.review_status, SocialSignal.ReviewStatus.APPROVED)
        self.signal.refresh_from_db()
        self.assertEqual(self.signal.review_status, SocialSignal.ReviewStatus.APPROVED)

    def test_person_match_by_linkedin_url(self):
        person = Person.objects.create(
            full_name="Existing Person",
            linkedin_url="https://www.linkedin.com/in/janesmith",
        )
        from apps.pre_event_signals.services.signal_processor import process_raw_signal

        raw = {
            "publicIdentifier": "janesmith",
            "fullName": "Jane Smith",
            "profileUrl": "https://www.linkedin.com/in/janesmith",
            "postedAt": "2026-05-15T12:00:00Z",
        }
        signal = process_raw_signal(
            raw, self.event, self.workspace, "hashtag_post", "linkedin"
        )
        self.assertEqual(signal.person_id, person.id)
