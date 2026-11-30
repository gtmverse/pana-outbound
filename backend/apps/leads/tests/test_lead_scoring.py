"""Tests for ICP Match and AI Lead scoring."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.lead_scoring import (
    ScoringContext,
    compute_ai_lead_score,
    compute_icp_match_score,
    recompute_and_persist_lead_scores,
    scoring_context_from_lead,
    scoring_context_from_signal,
    maybe_recompute_lead_scores_after_update,
)
from apps.pre_event_signals.models import PreEventSignalConfig, SocialSignal
from apps.workspaces.models import Workspace, WorkspaceICPConfig, WorkspaceMembership

User = get_user_model()


class LeadScoringTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="lead-scoring@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Scoring WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
            target_icp="VP Sales at enterprise SaaS companies",
        )
        WorkspaceICPConfig.objects.create(
            workspace=self.workspace,
            target_job_titles=["VP Sales", "Director of Sales"],
            target_industry_verticals=["SaaS"],
            company_size_range={"min": 50, "max": 500},
            preferred_regions=["United States", "US"],
        )
        self.person = Person.objects.create(
            primary_email="score@acme.com",
            full_name="Jane Doe",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            first_name="Jane",
            last_name="Doe",
            company="Acme SaaS",
            job_title="VP Sales",
            industry="Software",
            employee_count=120,
            annual_revenue="10m_50m",
            country="United States",
            event_interest_level="hot",
            interested_in=["product_demo"],
            purchase_timeline="0_30_days",
            deal_budget_range="50k_100k",
            meeting_intent="yes",
            customer_type="prospect",
            source="pre_event_signal",
            captured_by=self.user,
            raw_payload={"signal_score": 85},
        )

    def test_icp_match_example_like_score(self):
        ctx = scoring_context_from_lead(self.lead, workspace=self.workspace)
        score, breakdown = compute_icp_match_score(
            ctx,
            workspace=self.workspace,
            event=self.event,
        )
        self.assertGreaterEqual(score, 60)
        self.assertTrue(breakdown["job_title"]["matched"])
        self.assertTrue(breakdown["company_size"]["matched"])

    def test_ai_lead_score_weighted_total(self):
        ctx = scoring_context_from_lead(self.lead, workspace=self.workspace)
        icp_score, _ = compute_icp_match_score(
            ctx,
            workspace=self.workspace,
            event=self.event,
        )
        ai_score, breakdown = compute_ai_lead_score(icp_score, ctx)
        self.assertGreaterEqual(ai_score, 70)
        self.assertIn("icp_match", breakdown)

    def test_recompute_persists_on_lead(self):
        result = recompute_and_persist_lead_scores(
            self.lead,
            workspace=self.workspace,
            event=self.event,
        )
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.icp_match_score, result["icp_match_score"])
        self.assertEqual(self.lead.ai_lead_score, result["ai_lead_score"])
        self.assertEqual(self.lead.lead_score, self.lead.ai_lead_score)

    def test_signal_context_uses_enrichment(self):
        PreEventSignalConfig.objects.create(
            event=self.event,
            workspace=self.workspace,
        )
        signal = SocialSignal.objects.create(
            event=self.event,
            workspace=self.workspace,
            platform=SocialSignal.Platform.LINKEDIN,
            signal_type=SocialSignal.SignalType.HASHTAG_POST,
            social_handle="jane",
            social_headline="VP Sales at Acme SaaS",
            signal_date="2026-05-15T12:00:00Z",
            signal_score=80,
            enrichment_data={
                "employee_count": 120,
                "industry": "SaaS",
                "company": "Acme SaaS",
            },
        )
        ctx = scoring_context_from_signal(signal, workspace=self.workspace)
        score, breakdown = compute_icp_match_score(
            ctx,
            workspace=self.workspace,
            event=self.event,
        )
        self.assertGreaterEqual(score, 15)
        self.assertTrue(breakdown["company_size"]["matched"])

    def test_partial_title_match(self):
        ctx = ScoringContext(
            job_title="Sales Director",
            headline="Sales Director at Acme",
        )
        from apps.events.services.event_icp import resolve_effective_icp

        effective = resolve_effective_icp(self.workspace, event=self.event)
        score, breakdown = compute_icp_match_score(
            ctx,
            effective=effective,
        )
        self.assertEqual(breakdown["job_title"]["match_type"], "partial")
        self.assertEqual(breakdown["job_title"]["score"], 15)

    def test_maybe_recompute_skips_manual_lead_score(self):
        self.lead.event_interest_level = "cold"
        self.lead.lead_score = 42
        self.lead.save(update_fields=["event_interest_level", "lead_score"])
        maybe_recompute_lead_scores_after_update(
            self.lead,
            {"event_interest_level"},
            workspace=self.workspace,
            event=self.event,
            lead_score_manually_set=False,
        )
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.lead_score, self.lead.ai_lead_score)

    def test_patch_qualification_field_recomputes_scores(self):
        client = APIClient()
        client.force_authenticate(user=self.user)
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/"
        response = client.patch(
            url,
            {"event_interest_level": "cold"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.lead.refresh_from_db()
        self.assertIsNotNone(self.lead.icp_match_score)
        self.assertIsNotNone(self.lead.ai_lead_score)
        self.assertIn("icp_match_score", response.data)
        self.assertEqual(self.lead.lead_score, self.lead.ai_lead_score)

    def test_patch_lead_score_preserves_manual_override(self):
        client = APIClient()
        client.force_authenticate(user=self.user)
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/"
        response = client.patch(
            url,
            {"lead_score": 42, "event_interest_level": "cold"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.lead_score, 42)
        self.assertNotEqual(self.lead.lead_score, self.lead.ai_lead_score)
