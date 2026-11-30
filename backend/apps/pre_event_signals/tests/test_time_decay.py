from datetime import date

from django.test import TestCase

from apps.pre_event_signals.services.signal_processor import (
    time_decay_multiplier,
    score_signal,
)


class TimeDecayTests(TestCase):
    EVENT = date(2026, 6, 1)

    def test_signal_14_days_before_event_no_decay(self):
        signal_date = date(2026, 5, 18)
        self.assertEqual(time_decay_multiplier(signal_date, self.EVENT), 1.0)

    def test_signal_60_days_before_event_partial_decay(self):
        signal_date = date(2026, 4, 2)
        decay = time_decay_multiplier(signal_date, self.EVENT)
        self.assertGreater(decay, 0.3)
        self.assertLess(decay, 1.0)

    def test_signal_180_days_before_event_max_decay(self):
        signal_date = date(2025, 12, 3)
        self.assertEqual(time_decay_multiplier(signal_date, self.EVENT), 0.3)

    def test_signal_after_event_no_decay(self):
        signal_date = date(2026, 6, 5)
        self.assertEqual(time_decay_multiplier(signal_date, self.EVENT), 1.0)

    def test_unknown_date_neutral_multiplier(self):
        self.assertEqual(time_decay_multiplier(None, self.EVENT), 0.7)
        self.assertEqual(time_decay_multiplier(date(2026, 5, 1), None), 0.7)

    def test_score_signal_applies_decay(self):
        score, breakdown = score_signal(
            signal_type="hashtag_post",
            engagement_count=0,
            has_email=False,
            profile_completeness=0.0,
            signal_date=date(2025, 12, 3),
            event_start_date=self.EVENT,
        )
        self.assertLess(score, 60)
        self.assertEqual(breakdown["decay_multiplier"], 0.3)
        self.assertEqual(breakdown["days_before_event"], 180)
