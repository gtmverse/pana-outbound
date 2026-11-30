"""Capacity-aware sequence send scheduling."""

from datetime import datetime, time, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.test import SimpleTestCase

from apps.email_campaigns.models import SequenceTriggerType
from apps.email_campaigns.services.enrollment import (
    BEAT_PICKUP_BUFFER_SECONDS,
    MAX_UNDER_CAPACITY_GAP_SECONDS,
    MIN_SEND_INTERVAL_SECONDS,
    _compute_next_send_at,
    _day_send_budget,
    _slot_datetime,
    _slot_in_range,
    _slot_spacing_seconds,
    sequence_uses_capacity_spacing,
)


class _FakeStep:
    delay_days = 0
    delay_hours = 0


class _FakeWaitStep:
    delay_days = 0
    delay_hours = 2


class _FakeSequence:
    timezone = 'UTC'
    send_window_start = time(9, 0)
    send_window_end = time(17, 0)
    sender_pool = []
    sender_connection_id = None
    send_weekdays = [0, 1, 2, 3, 4]
    trigger_type = SequenceTriggerType.MANUAL_ENROLLMENT


class _FakeTriggerSequence(_FakeSequence):
    trigger_type = SequenceTriggerType.LEAD_CREATED


class CapacityScheduleTests(SimpleTestCase):
    def test_slots_spread_across_window(self):
        seq = _FakeSequence()
        day = datetime(2026, 8, 6, tzinfo=dt_timezone.utc).date()
        first = _slot_datetime(seq, day, 0, 50)
        mid = _slot_datetime(seq, day, 25, 50)
        last = _slot_datetime(seq, day, 49, 50)
        self.assertLess(first, mid)
        self.assertLess(mid, last)
        self.assertEqual(first.astimezone(dt_timezone.utc).hour, 9)

    def test_under_capacity_uses_max_gap_not_full_day_spread(self):
        """With capacity 10, gaps are capped (~15m) instead of ~48m across 9–5."""
        start = datetime(2026, 8, 6, 9, 0, tzinfo=dt_timezone.utc)
        end = datetime(2026, 8, 6, 17, 0, tzinfo=dt_timezone.utc)
        spacing = _slot_spacing_seconds(int((end - start).total_seconds()) - 60, 10)
        self.assertEqual(spacing, MAX_UNDER_CAPACITY_GAP_SECONDS)
        first = _slot_in_range(start, end, 0, 10)
        second = _slot_in_range(start, end, 1, 10)
        third = _slot_in_range(start, end, 2, 10)
        gap = (second - first).total_seconds()
        self.assertAlmostEqual(gap, MAX_UNDER_CAPACITY_GAP_SECONDS, delta=1)
        self.assertLess(
            (third - first).total_seconds(),
            3 * MAX_UNDER_CAPACITY_GAP_SECONDS + 5,
        )

    def test_spacing_never_faster_than_min_interval(self):
        # Tiny remaining window / huge budget would otherwise produce tiny gaps.
        self.assertGreaterEqual(
            _slot_spacing_seconds(120, 50),
            MIN_SEND_INTERVAL_SECONDS,
        )

    def test_mid_window_budget_is_proportional(self):
        seq = _FakeSequence()
        # Thursday 2026-08-06 15:00 UTC — 2h left of 8h window → 25% of 50 = 13
        candidate = datetime(2026, 8, 6, 15, 0, tzinfo=dt_timezone.utc)
        day = candidate.date()
        budget, range_start, range_end = _day_send_budget(
            seq,
            day,
            candidate_local=candidate,
            full_capacity=50,
        )
        self.assertEqual(budget, 13)
        self.assertEqual(range_start, candidate)
        self.assertEqual(range_end.hour, 17)

    @patch(
        'apps.email_campaigns.services.enrollment.sequence_daily_capacity',
        return_value=50,
    )
    @patch(
        'apps.email_campaigns.services.enrollment._scheduled_count_on_day',
        return_value=0,
    )
    def test_start_at_3pm_does_not_dump_full_cap_today(self, _count, _cap):
        seq = _FakeSequence()
        step = _FakeStep()
        base = datetime(2026, 8, 6, 15, 0, tzinfo=dt_timezone.utc)  # Thu 3pm

        # First today slot stays today after 3pm
        first = _compute_next_send_at(seq, step, base_time=base, queue_index=0)
        self.assertEqual(first.astimezone(dt_timezone.utc).day, 6)
        self.assertGreaterEqual(first.astimezone(dt_timezone.utc).hour, 15)

        # 13th (index 12) still today; 14th (index 13) → tomorrow 9am window
        thirteenth = _compute_next_send_at(seq, step, base_time=base, queue_index=12)
        fourteenth = _compute_next_send_at(seq, step, base_time=base, queue_index=13)
        self.assertEqual(thirteenth.astimezone(dt_timezone.utc).day, 6)
        self.assertEqual(fourteenth.astimezone(dt_timezone.utc).day, 7)
        self.assertEqual(fourteenth.astimezone(dt_timezone.utc).hour, 9)

    @patch(
        'apps.email_campaigns.services.enrollment.sequence_daily_capacity',
        return_value=2,
    )
    @patch(
        'apps.email_campaigns.services.enrollment._scheduled_count_on_day',
        side_effect=[2, 0],
    )
    def test_overflow_moves_to_next_day(self, _count, _cap):
        seq = _FakeSequence()
        step = _FakeStep()
        base = datetime(2026, 8, 6, 10, 0, tzinfo=dt_timezone.utc)
        out = _compute_next_send_at(seq, step, base_time=base, queue_index=0)
        self.assertEqual(out.astimezone(dt_timezone.utc).day, 7)

    @patch(
        'apps.email_campaigns.services.enrollment.sequence_daily_capacity',
        return_value=50,
    )
    @patch(
        'apps.email_campaigns.services.enrollment._scheduled_count_on_day',
        return_value=0,
    )
    @patch(
        'apps.email_campaigns.services.enrollment.timezone.now',
        return_value=datetime(2026, 8, 6, 16, 59, 30, tzinfo=dt_timezone.utc),
    )
    def test_activation_uses_beat_pickup_buffer(self, _now, _count, _cap):
        seq = _FakeSequence()
        step = _FakeStep()
        out = _compute_next_send_at(
            seq,
            step,
            base_time=datetime(2026, 8, 6, 16, 59, 0, tzinfo=dt_timezone.utc),
            queue_index=0,
        )
        self.assertGreaterEqual(
            out,
            datetime(2026, 8, 6, 16, 59, 30, tzinfo=dt_timezone.utc)
            + timedelta(seconds=BEAT_PICKUP_BUFFER_SECONDS),
        )

    def test_action_triggers_skip_capacity_spacing_flag(self):
        self.assertFalse(sequence_uses_capacity_spacing(_FakeTriggerSequence()))
        self.assertTrue(sequence_uses_capacity_spacing(_FakeSequence()))

    @patch(
        'apps.email_campaigns.services.enrollment.sequence_daily_capacity',
        return_value=50,
    )
    @patch(
        'apps.email_campaigns.services.enrollment._scheduled_count_on_day',
        return_value=0,
    )
    @patch(
        'apps.email_campaigns.services.enrollment.timezone.now',
        return_value=datetime(2026, 8, 6, 10, 0, tzinfo=dt_timezone.utc),
    )
    def test_action_trigger_does_not_drip_space_multiple_leads(
        self, _now, _count, _cap
    ):
        seq = _FakeTriggerSequence()
        step = _FakeStep()
        base = datetime(2026, 8, 6, 10, 0, tzinfo=dt_timezone.utc)
        first = _compute_next_send_at(seq, step, base_time=base, queue_index=0)
        second = _compute_next_send_at(seq, step, base_time=base, queue_index=5)
        # Same moment — no 15m capacity drip between action-trigger enrollments.
        self.assertEqual(first, second)

    @patch(
        'apps.email_campaigns.services.enrollment.sequence_daily_capacity',
        return_value=50,
    )
    @patch(
        'apps.email_campaigns.services.enrollment._scheduled_count_on_day',
        return_value=0,
    )
    @patch(
        'apps.email_campaigns.services.enrollment.timezone.now',
        return_value=datetime(2026, 8, 6, 10, 0, tzinfo=dt_timezone.utc),
    )
    def test_action_trigger_still_honors_step_wait(self, _now, _count, _cap):
        seq = _FakeTriggerSequence()
        step = _FakeWaitStep()
        base = datetime(2026, 8, 6, 10, 0, tzinfo=dt_timezone.utc)
        out = _compute_next_send_at(seq, step, base_time=base, queue_index=0)
        self.assertEqual(out.astimezone(dt_timezone.utc).hour, 12)

    @patch(
        'apps.email_campaigns.services.enrollment.sequence_daily_capacity',
        return_value=2,
    )
    @patch(
        'apps.email_campaigns.services.enrollment._scheduled_count_on_day',
        side_effect=[2, 0],
    )
    @patch(
        'apps.email_campaigns.services.enrollment.timezone.now',
        return_value=datetime(2026, 8, 6, 10, 0, tzinfo=dt_timezone.utc),
    )
    def test_action_trigger_hard_capacity_overflows_next_day(
        self, _now, _count, _cap
    ):
        seq = _FakeTriggerSequence()
        step = _FakeStep()
        base = datetime(2026, 8, 6, 10, 0, tzinfo=dt_timezone.utc)
        out = _compute_next_send_at(seq, step, base_time=base, queue_index=0)
        self.assertEqual(out.astimezone(dt_timezone.utc).day, 7)
        self.assertEqual(out.astimezone(dt_timezone.utc).hour, 9)
