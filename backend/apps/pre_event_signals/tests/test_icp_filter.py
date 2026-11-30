from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.pre_event_signals.models import PreEventSignalConfig, SocialSignal
from apps.pre_event_signals.services.icp_filter import score_signal_icp_match
from apps.pre_event_signals.services.signal_processor import apply_icp_scoring
from apps.workspaces.models import Workspace, WorkspaceICPConfig, WorkspaceMembership

User = get_user_model()


class ICPFilterTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="icp@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="ICP WS")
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
        )
        PreEventSignalConfig.objects.create(
            event=self.event,
            workspace=self.workspace,
        )
        WorkspaceICPConfig.objects.create(
            workspace=self.workspace,
            target_job_titles=["VP Sales", "Director"],
            target_industry_verticals=["SaaS"],
            company_size_range={"min": 50, "max": 500},
        )

    def _make_signal(self, **kwargs):
        defaults = {
            "event": self.event,
            "workspace": self.workspace,
            "platform": SocialSignal.Platform.LINKEDIN,
            "signal_type": SocialSignal.SignalType.HASHTAG_POST,
            "social_handle": "jane",
            "social_headline": "VP Sales at SaaS Co",
            "signal_date": "2026-05-15T12:00:00Z",
        }
        defaults.update(kwargs)
        return SocialSignal.objects.create(**defaults)

    def test_strong_match_title_and_seniority(self):
        signal = self._make_signal()
        score, breakdown = score_signal_icp_match(signal, self.workspace)
        self.assertGreaterEqual(score, 45)
        self.assertTrue(breakdown["job_title"]["matched"])
        self.assertTrue(breakdown["decision_role"]["matched"])

    def test_weak_match_no_criteria_overlap(self):
        signal = self._make_signal(social_headline="Student intern")
        score, _ = score_signal_icp_match(signal, self.workspace)
        self.assertLess(score, 40)

    def test_no_icp_config_returns_neutral(self):
        other_ws = Workspace.objects.create(name="Other")
        signal = self._make_signal(workspace=other_ws, event=self.event)
        score, breakdown = score_signal_icp_match(signal, other_ws)
        self.assertEqual(score, 50)
        self.assertEqual(breakdown["reason"], "no_icp_configured")

    def test_auto_dismiss_below_threshold(self):
        config = PreEventSignalConfig.objects.get(event=self.event)
        config.auto_dismiss_below_icp = 80
        config.save()

        signal = self._make_signal(social_headline="Student intern")
        apply_icp_scoring(signal, self.workspace, self.event)
        signal.refresh_from_db()
        self.assertEqual(signal.review_status, SocialSignal.ReviewStatus.DISMISSED)

    def test_event_target_icp_improves_match(self):
        self.event.target_icp = "HR Director at enterprise healthcare companies"
        self.event.save(update_fields=["target_icp"])
        signal = self._make_signal(social_headline="HR Director at Acme Healthcare")
        score, breakdown = score_signal_icp_match(
            signal,
            self.workspace,
            event=self.event,
        )
        self.assertGreaterEqual(score, 25)
        self.assertTrue(breakdown["job_title"]["matched"])

    def test_icp_backfill_sets_status_correctly(self):
        signal = self._make_signal()
        apply_icp_scoring(signal, self.workspace, self.event)
        signal.refresh_from_db()
        self.assertIsNotNone(signal.icp_score)
        self.assertIn(signal.icp_match_status, ("strong", "partial", "weak"))

    def test_size_match_uses_enrichment_employee_count(self):
        signal = self._make_signal(
            social_headline="Account Executive",
            enrichment_data={"employee_count": 120, "industry": "SaaS"},
        )
        score, breakdown = score_signal_icp_match(
            signal,
            self.workspace,
            event=self.event,
        )
        self.assertTrue(breakdown["company_size"]["matched"])
        self.assertGreaterEqual(score, 25)
