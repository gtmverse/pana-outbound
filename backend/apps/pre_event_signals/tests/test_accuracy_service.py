from datetime import date
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.pre_event_signals.models import SignalAccuracyReport, SocialSignal
from apps.pre_event_signals.services.accuracy_service import (
    generate_accuracy_report,
    recalibrate_score_weights,
)
from apps.workspaces.models import Workspace, WorkspaceICPConfig, WorkspaceMembership

User = get_user_model()


class AccuracyServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="accuracy@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Accuracy WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date=date(2026, 6, 1),
        )
        self.person = Person.objects.create(full_name="Jane Smith")
        self._handles = 0

    def _make_lead(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "event": self.event,
            "person": self.person,
            "first_name": "Jane",
            "last_name": "Smith",
            "display_name": "Jane Smith",
            "source": "ocr",
            "linkedin_url": "https://www.linkedin.com/in/janesmith",
        }
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    def _make_signal_lead(self, **kwargs):
        """Lead created by approving a signal — not attendance on its own."""
        return self._make_lead(source="pre_event_signal", **kwargs)

    def _make_signal(self, **kwargs):
        self._handles += 1
        defaults = {
            "event": self.event,
            "workspace": self.workspace,
            "platform": SocialSignal.Platform.LINKEDIN,
            "signal_type": SocialSignal.SignalType.HASHTAG_POST,
            "social_handle": f"handle-{self._handles}",
            "social_name": "Jane Smith",
            "social_profile_url": "https://www.linkedin.com/in/janesmith",
            "signal_date": "2026-05-15T12:00:00Z",
            "review_status": SocialSignal.ReviewStatus.APPROVED,
            "signal_score": 85,
        }
        defaults.update(kwargs)
        return SocialSignal.objects.create(**defaults)

    def _make_unrelated_attendee(self):
        """Someone else scanned at the event, so attendance data exists."""
        return self._make_lead(
            person=Person.objects.create(full_name="Other Person"),
            first_name="Other",
            last_name="Person",
            display_name="Other Person",
            linkedin_url="https://www.linkedin.com/in/other-person",
        )

    def test_signal_lead_alone_is_not_attendance(self):
        # Regression: approving a signal creates a lead on the event; that lead
        # used to count as proof the person attended (always ~100%).
        lead = self._make_signal_lead()
        signal = self._make_signal(lead=lead, person=self.person)
        self._make_unrelated_attendee()
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertEqual(report.total_matched_attendees, 0)
        self.assertEqual(report.overall_accuracy_pct, 0.0)
        self.assertIn(str(signal.id), report.unmatched_signal_ids)

    def test_signal_lead_checked_in_counts(self):
        lead = self._make_signal_lead(custom_fields_data={"checked_in": True})
        signal = self._make_signal(lead=lead)
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertEqual(report.total_matched_attendees, 1)
        self.assertIn(str(signal.id), report.matched_lead_ids)

    def test_signal_lead_recaptured_at_event_counts(self):
        lead = self._make_signal_lead(latest_event_source="badge_scan")
        signal = self._make_signal(lead=lead)
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertIn(str(signal.id), report.matched_lead_ids)

    def test_matched_by_person_id(self):
        self._make_lead()
        signal = self._make_signal(person=self.person, social_profile_url="")
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertEqual(report.total_matched_attendees, 1)
        self.assertIn(str(signal.id), report.matched_lead_ids)

    def test_matched_by_linkedin_url_ignoring_format(self):
        self._make_lead(
            person=Person.objects.create(full_name="J. Smith"),
            display_name="J. Smith",
        )
        signal = self._make_signal(
            social_name="",
            social_profile_url="linkedin.com/in/JaneSmith/",
        )
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertIn(str(signal.id), report.matched_lead_ids)

    def test_matched_by_exact_name(self):
        self._make_lead()
        signal = self._make_signal(social_name="Jane Smith", social_profile_url="")
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertIn(str(signal.id), report.matched_lead_ids)

    def test_crm_contact_is_not_attendance(self):
        self._make_lead(source="hubspot", latest_event_source="existing_crm_contact")
        self._make_unrelated_attendee()
        signal = self._make_signal(person=self.person)
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertIn(str(signal.id), report.unmatched_signal_ids)

    def test_unmatched_signal_counted_correctly(self):
        self._make_unrelated_attendee()
        self._make_signal(social_name="Nobody", social_profile_url="")
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertEqual(report.total_matched_attendees, 0)
        self.assertEqual(len(report.unmatched_signal_ids), 1)

    def test_no_attendance_data_gives_no_report(self):
        lead = self._make_signal_lead()
        self._make_signal(lead=lead)
        SignalAccuracyReport.objects.create(
            event=self.event, workspace=self.workspace, overall_accuracy_pct=100.0
        )
        self.assertIsNone(generate_accuracy_report(self.event, self.workspace))
        self.assertFalse(SignalAccuracyReport.objects.filter(event=self.event).exists())

    def test_accuracy_by_type_calculated(self):
        self._make_lead()
        self._make_signal(
            person=self.person,
            signal_type=SocialSignal.SignalType.SPEAKER_ENGAGEMENT,
        )
        self._make_signal(
            social_name="Nobody",
            social_profile_url="",
            signal_type=SocialSignal.SignalType.LIKE,
        )
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertAlmostEqual(
            report.accuracy_by_type[SocialSignal.SignalType.SPEAKER_ENGAGEMENT],
            1.0,
        )
        self.assertAlmostEqual(report.accuracy_by_type[SocialSignal.SignalType.LIKE], 0.0)

    def test_accuracy_by_score_band(self):
        self._make_lead()
        self._make_signal(person=self.person, signal_score=90)
        self._make_signal(social_name="Nobody", social_profile_url="", signal_score=45)
        report = generate_accuracy_report(self.event, self.workspace)
        self.assertEqual(report.accuracy_by_score_band["80-100"], 1.0)
        self.assertEqual(report.accuracy_by_score_band["40-59"], 0.0)

    def test_weight_suggestions_nudge_direction(self):
        SignalAccuracyReport.objects.create(
            event=self.event,
            workspace=self.workspace,
            total_approved=10,
            total_matched_attendees=8,
            overall_accuracy_pct=80.0,
            accuracy_by_type={
                SocialSignal.SignalType.SPEAKER_ENGAGEMENT: 0.8,
                SocialSignal.SignalType.LIKE: 0.2,
            },
        )
        other_event = Event.objects.create(
            workspace=self.workspace,
            name="Other",
            owner=self.user,
        )
        SignalAccuracyReport.objects.create(
            event=other_event,
            workspace=self.workspace,
            total_approved=10,
            total_matched_attendees=5,
            overall_accuracy_pct=50.0,
            accuracy_by_type={
                SocialSignal.SignalType.SPEAKER_ENGAGEMENT: 0.6,
                SocialSignal.SignalType.LIKE: 0.1,
            },
        )
        suggestions = recalibrate_score_weights(self.workspace)
        self.assertGreater(
            suggestions[SocialSignal.SignalType.SPEAKER_ENGAGEMENT]["suggested"],
            suggestions[SocialSignal.SignalType.SPEAKER_ENGAGEMENT]["current"],
        )
        self.assertLess(
            suggestions[SocialSignal.SignalType.LIKE]["suggested"],
            suggestions[SocialSignal.SignalType.LIKE]["current"],
        )

    def test_weight_suggestions_start_from_workspace_overrides(self):
        WorkspaceICPConfig.objects.create(
            workspace=self.workspace,
            primary_industry="",
            signal_weight_overrides={SocialSignal.SignalType.LIKE: 35},
        )
        SignalAccuracyReport.objects.create(
            event=self.event,
            workspace=self.workspace,
            accuracy_by_type={SocialSignal.SignalType.LIKE: 0.5},
        )
        suggestion = recalibrate_score_weights(self.workspace)[SocialSignal.SignalType.LIKE]
        self.assertEqual(suggestion["current"], 35)
        self.assertEqual(suggestion["suggested"], 35)

    def test_report_regenerated_on_rerun(self):
        self._make_lead()
        self._make_signal(person=self.person)
        first = generate_accuracy_report(self.event, self.workspace)
        second = generate_accuracy_report(self.event, self.workspace)
        self.assertEqual(
            SignalAccuracyReport.objects.filter(event=self.event).count(),
            1,
        )
        self.assertEqual(first.id, second.id)
        self.assertEqual(second.total_matched_attendees, 1)

    def test_regenerate_command_fixes_inflated_report(self):
        lead = self._make_signal_lead()
        self._make_signal(lead=lead)
        self._make_unrelated_attendee()
        SignalAccuracyReport.objects.create(
            event=self.event,
            workspace=self.workspace,
            total_approved=1,
            total_matched_attendees=1,
            overall_accuracy_pct=100.0,
        )

        out = StringIO()
        call_command("regenerate_accuracy_reports", "--dry-run", stdout=out)
        self.assertIn("100.0% -> 0.0%", out.getvalue())
        report = SignalAccuracyReport.objects.get(event=self.event)
        self.assertEqual(report.overall_accuracy_pct, 100.0)

        call_command("regenerate_accuracy_reports", stdout=StringIO())
        report.refresh_from_db()
        self.assertEqual(report.overall_accuracy_pct, 0.0)
