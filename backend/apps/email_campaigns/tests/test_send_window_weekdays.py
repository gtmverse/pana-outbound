"""Send window + weekday scheduling for sequence next_send_at."""

from datetime import datetime, time, timezone as dt_timezone

from django.test import SimpleTestCase

from apps.email_campaigns.services.enrollment import _adjust_for_send_window


class _FakeSequence:
    def __init__(
        self,
        *,
        timezone='UTC',
        send_window_start=time(9, 0),
        send_window_end=time(17, 0),
        send_weekdays=None,
    ):
        self.timezone = timezone
        self.send_window_start = send_window_start
        self.send_window_end = send_window_end
        self.send_weekdays = send_weekdays if send_weekdays is not None else [0, 1, 2, 3, 4]


class SendWindowWeekdayTests(SimpleTestCase):
    def test_inside_window_weekday_unchanged(self):
        # Wednesday 2026-08-05 12:00 UTC
        dt = datetime(2026, 8, 5, 12, 0, tzinfo=dt_timezone.utc)
        out = _adjust_for_send_window(_FakeSequence(), dt)
        self.assertEqual(out, dt)

    def test_before_window_same_day(self):
        dt = datetime(2026, 8, 5, 7, 0, tzinfo=dt_timezone.utc)
        out = _adjust_for_send_window(_FakeSequence(), dt)
        self.assertEqual(out.astimezone(dt_timezone.utc).hour, 9)
        self.assertEqual(out.astimezone(dt_timezone.utc).day, 5)

    def test_friday_after_window_jumps_to_monday(self):
        # Friday 2026-08-07 18:00 UTC → Monday 09:00
        dt = datetime(2026, 8, 7, 18, 0, tzinfo=dt_timezone.utc)
        out = _adjust_for_send_window(_FakeSequence(), dt)
        local = out.astimezone(dt_timezone.utc)
        self.assertEqual(local.weekday(), 0)  # Monday
        self.assertEqual(local.day, 10)
        self.assertEqual(local.hour, 9)

    def test_saturday_jumps_to_monday(self):
        dt = datetime(2026, 8, 8, 12, 0, tzinfo=dt_timezone.utc)
        out = _adjust_for_send_window(_FakeSequence(), dt)
        local = out.astimezone(dt_timezone.utc)
        self.assertEqual(local.weekday(), 0)
        self.assertEqual(local.day, 10)
        self.assertEqual(local.hour, 9)

    def test_weekend_only_schedule(self):
        seq = _FakeSequence(send_weekdays=[5, 6])
        # Wednesday noon → Saturday 09:00
        dt = datetime(2026, 8, 5, 12, 0, tzinfo=dt_timezone.utc)
        out = _adjust_for_send_window(seq, dt)
        local = out.astimezone(dt_timezone.utc)
        self.assertEqual(local.weekday(), 5)
        self.assertEqual(local.day, 8)
        self.assertEqual(local.hour, 9)
