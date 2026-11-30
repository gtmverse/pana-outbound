"""Signal reading rules, pre-enrichment ICP estimates and rescoring on ICP changes."""

from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.services.lead_scoring import ScoringContext, compute_icp_match_score
from apps.pre_event_signals.models import PreEventSignalConfig, SocialSignal
from apps.pre_event_signals.services.signal_intelligence import (
    analyze_signal_intelligence,
    company_post_eligible_for_engager_scrape,
    detect_roles,
    event_terms,
)
from apps.pre_event_signals.services.signal_processor import apply_icp_scoring, rescore_signal
from apps.workspaces.models import Workspace, WorkspaceICPProfile, WorkspaceMembership

User = get_user_model()


class DetectRolesTests(SimpleTestCase):
    def assertRoles(self, text, expected, **kwargs):
        self.assertEqual(sorted(detect_roles(text, **kwargs)), sorted(expected), text)

    def test_negated_attendance_is_not_attending(self):
        self.assertRoles("Sadly I won't make it to SaaStr this year", ["not_attending"])
        self.assertRoles("Not attending this year, enjoy everyone!", ["not_attending"])
        self.assertRoles("I can't attend SaaStr, have fun", ["not_attending"])
        self.assertRoles("I'll be missing it this year", ["not_attending"])

    def test_negated_cue_is_dropped(self):
        self.assertRoles("No booth this year, just walking around", [])
        self.assertRoles("Not speaking at SaaStr this year, but attending", ["attending"])

    def test_idioms_are_not_negation(self):
        self.assertRoles("Can't wait for SaaStr next week!", ["attending"])
        self.assertRoles("Not going to lie, can't wait for SaaStr", ["attending"])
        self.assertRoles("Don't miss it! Register today", [])

    def test_loose_words_need_event_context(self):
        self.assertRoles("We take a stand on climate change", [])
        self.assertRoles("Great town hall meeting today", [])
        self.assertRoles("Register now for our webinar", [])
        self.assertRoles("Our new solar panel line launches today", [])
        self.assertRoles("Partnering with Acme to deliver faster shipping", [])
        self.assertRoles("Visit us at stand B12 in Hall 4", ["booth"])
        self.assertRoles("Just registered for #SaaStr!", ["attending"])
        self.assertRoles("Join our panel discussion on AI", ["speaking"])

    def test_questions_are_not_attendance(self):
        self.assertRoles("Who's attending SaaStr?", [])

    def test_common_attendance_phrases(self):
        self.assertRoles("Our team will be there again this year!", ["attending"])
        self.assertRoles("Looking forward to walking the floor at #Expo", ["attending"])

    def test_company_post_without_cue_has_no_role(self):
        self.assertRoles("We are hiring engineers", [], author_kind="company")
        self.assertFalse(company_post_eligible_for_engager_scrape([]))
        self.assertFalse(company_post_eligible_for_engager_scrape(["not_attending"]))
        self.assertTrue(company_post_eligible_for_engager_scrape(["booth"]))


class _Stub:
    author_kind = "person"
    social_profile_url = "https://www.linkedin.com/in/jane"
    post_url = ""
    post_content = ""
    signal_date = None
    engagement_count = 0
    signal_score = 50
    icp_score = None

    def __init__(self, signal_type, posts):
        self.signal_type = signal_type
        self.intelligence_data = {"posts": posts}


class _Event:
    name = "Midwest Packaging Expo 2026"
    signal_config = None


def _post(text, signal_type):
    return {"post_url": "", "post_content": text, "engagement_count": 0, "signal_type": signal_type}


class AttendLikelihoodTests(SimpleTestCase):
    def test_like_only_is_capped(self):
        result = analyze_signal_intelligence(_Stub("like", [_post("", "like")]))
        self.assertLessEqual(result["attend_likelihood"]["score"], 35)
        self.assertIn("like_only", result["attend_likelihood"]["factors"])

    def test_text_on_a_like_is_ignored(self):
        result = analyze_signal_intelligence(
            _Stub("like", [_post("Speaking at the keynote!", "like")])
        )
        self.assertEqual(result["role_labels"], [])

    def test_not_attending_lowers_likelihood(self):
        going = analyze_signal_intelligence(_Stub("comment", [_post("See you there!", "comment")]))
        not_going = analyze_signal_intelligence(
            _Stub("comment", [_post("Sadly I can't make it", "comment")])
        )
        self.assertIn("said_not_attending", not_going["attend_likelihood"]["factors"])
        self.assertLess(
            not_going["attend_likelihood"]["score"], going["attend_likelihood"]["score"] - 40
        )

    def test_rsvp_is_boosted(self):
        result = analyze_signal_intelligence(_Stub("event_page_rsvp", []))
        self.assertIn("rsvp", result["attend_likelihood"]["factors"])
        self.assertGreaterEqual(result["attend_likelihood"]["score"], 60)

    def test_speaker_post_must_name_the_event(self):
        unrelated = _Stub("speaker_post", [_post("Excited about our Q3 results", "speaker_post")])
        about_event = _Stub(
            "speaker_post",
            [_post("Speaking at Midwest Packaging Expo next month!", "speaker_post")],
        )
        self.assertEqual(analyze_signal_intelligence(unrelated, event=_Event())["role_labels"], [])
        self.assertIn(
            "speaking", analyze_signal_intelligence(about_event, event=_Event())["role_labels"]
        )

    def test_event_terms_include_name_without_year(self):
        self.assertIn("midwest packaging expo", event_terms(_Event()))


class IcpEstimateTests(SimpleTestCase):
    def test_title_match_without_company_data_is_estimated_higher(self):
        from apps.events.services.event_icp import EffectiveICP

        effective = EffectiveICP(
            target_job_titles=["VP Operations"],
            target_industry_verticals=["Manufacturing"],
            company_size_range={"min": 200, "max": 5000},
            target_seniority=["VP"],
            uses_workspace_config=True,
        )
        ctx = ScoringContext(headline="VP Operations at Acme Foods", company="Acme Foods")
        score, breakdown = compute_icp_match_score(ctx, effective)
        # Title 20 + seniority 10 + operations department 15; company data unknown.
        self.assertEqual(score, 45)
        self.assertEqual(breakdown["coverage"]["unknown"], ["industry", "company_size"])
        self.assertGreater(breakdown["estimated"], score)
        self.assertLessEqual(breakdown["estimated"], 100)

    def test_no_known_data_gives_no_estimate(self):
        from apps.events.services.event_icp import EffectiveICP

        effective = EffectiveICP(
            target_industry_verticals=["Manufacturing"], uses_workspace_config=True
        )
        _score, breakdown = compute_icp_match_score(ScoringContext(), effective)
        self.assertIsNone(breakdown["estimated"])


class SignalScoringTestBase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="scoring@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Scoring WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="admin", is_active=True
        )
        self.profile = WorkspaceICPProfile.objects.create(
            workspace=self.workspace,
            is_default=True,
            name="Ops",
            industries=["Manufacturing"],
            job_titles=["VP Operations"],
            seniority=["VP"],
            employees_min=200,
            employees_max=5000,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name="Midwest Packaging Expo 2026",
            start_date=date.today() + timedelta(days=30),
            city="Chicago",
            country="United States",
        )

    def make_signal(self, handle="jane", headline="VP Operations at Acme Foods", **extra):
        return SocialSignal.objects.create(
            event=self.event,
            workspace=self.workspace,
            platform="linkedin",
            signal_type=extra.pop("signal_type", "hashtag_post"),
            social_handle=handle,
            social_name=handle.title(),
            social_headline=headline,
            signal_date=timezone.now(),
            signal_score=60,
            **extra,
        )


class ApplyIcpScoringTests(SignalScoringTestBase):
    def test_unenriched_signal_uses_estimate(self):
        signal = self.make_signal()
        apply_icp_scoring(signal, self.workspace, self.event)
        signal.refresh_from_db()
        self.assertEqual(signal.icp_score_breakdown["score_basis"], "estimate")
        self.assertGreater(signal.icp_score, signal.icp_score_breakdown["normalised"])

    def test_enriched_signal_uses_full_score(self):
        signal = self.make_signal(
            enrichment_data={
                "status": "completed",
                "industry": "Manufacturing",
                "employee_count": 800,
                "company": "Acme Foods",
            }
        )
        apply_icp_scoring(signal, self.workspace, self.event)
        signal.refresh_from_db()
        self.assertEqual(signal.icp_score_breakdown["score_basis"], "full")
        self.assertEqual(signal.icp_score, signal.icp_score_breakdown["normalised"])

    def test_auto_dismiss_only_touches_pending_and_restores(self):
        PreEventSignalConfig.objects.create(
            event=self.event, workspace=self.workspace, auto_dismiss_below_icp=30
        )
        weak = self.make_signal(handle="intern", headline="Marketing Intern at Small Co")
        approved = self.make_signal(
            handle="approved",
            headline="Marketing Intern at Small Co",
            review_status=SocialSignal.ReviewStatus.APPROVED,
        )
        apply_icp_scoring(weak, self.workspace, self.event)
        apply_icp_scoring(approved, self.workspace, self.event)
        weak.refresh_from_db()
        approved.refresh_from_db()
        self.assertEqual(weak.review_status, SocialSignal.ReviewStatus.DISMISSED)
        self.assertEqual(approved.review_status, SocialSignal.ReviewStatus.APPROVED)

        # The ICP now targets interns, so the auto-dismissed signal comes back.
        self.profile.job_titles = ["Marketing Intern"]
        self.profile.seniority = []
        self.profile.industries = []
        self.profile.employees_min = None
        self.profile.employees_max = None
        self.profile.save()
        rescore_signal(weak)
        weak.refresh_from_db()
        self.assertEqual(weak.review_status, SocialSignal.ReviewStatus.PENDING)

    def test_completed_enrichment_rescores_signal(self):
        from apps.pre_event_signals.services import signal_enrichment

        signal = self.make_signal()
        apply_icp_scoring(signal, self.workspace, self.event)

        def fake_enrich(s):
            s.enrichment_data = {
                "status": "completed",
                "industry": "Manufacturing",
                "employee_count": 800,
            }
            s.save(update_fields=["enrichment_data"])
            return s.enrichment_data

        with patch.object(signal_enrichment, "_enrich_signal", side_effect=fake_enrich):
            signal_enrichment.enrich_signal(signal)
        signal.refresh_from_db()
        self.assertEqual(signal.icp_score_breakdown["score_basis"], "full")
        self.assertGreaterEqual(signal.icp_score, 70)


@override_settings(PLAN_ENFORCEMENT_MODE="off", CELERY_TASK_ALWAYS_EAGER=True)
class IcpChangeRescoreTests(SignalScoringTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.signal = self.make_signal(headline="Head of Finance at Acme Foods")
        rescore_signal(self.signal)
        self.signal.refresh_from_db()
        self.before = self.signal.icp_score

    def test_editing_the_profile_rescores_signals(self):
        url = f"/api/v1/workspaces/{self.workspace.id}/icp-profiles/{self.profile.id}/"
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.patch(url, {"job_titles": ["Head of Finance"]}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.signal.refresh_from_db()
        self.assertGreater(self.signal.icp_score, self.before)

    def test_changing_the_event_profile_rescores_signals(self):
        from apps.events.api.serializers import EventSerializer

        finance = WorkspaceICPProfile.objects.create(
            workspace=self.workspace, name="Finance", job_titles=["Head of Finance"]
        )
        with self.captureOnCommitCallbacks(execute=True):
            EventSerializer().update(self.event, {"icp_profile": finance})
        self.signal.refresh_from_db()
        self.assertGreater(self.signal.icp_score, self.before)

    def test_unrelated_event_edit_does_not_rescore(self):
        from apps.events.api.serializers import EventSerializer

        with patch(
            "apps.pre_event_signals.services.icp_rescore.queue_icp_rescore"
        ) as queue:
            EventSerializer().update(self.event, {"description": "New description"})
        queue.assert_not_called()


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class LikelihoodSortTests(SignalScoringTestBase):
    def test_signals_sort_by_attend_likelihood(self):
        low = self.make_signal(handle="low", signal_type="like")
        high = self.make_signal(handle="high", signal_type="event_page_rsvp")
        for s in (low, high):
            rescore_signal(s)
        client = APIClient()
        client.force_authenticate(self.user)
        response = client.get(
            f"/api/v1/{self.workspace.id}/events/{self.event.id}/signals/",
            {"sort": "likelihood", "page_size": 10},
        )
        self.assertEqual(response.status_code, 200, response.content)
        ids = [r["id"] for r in response.json()["results"]]
        self.assertEqual(ids, [str(high.id), str(low.id)])
