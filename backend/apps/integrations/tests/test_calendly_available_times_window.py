"""Calendly availability window: start_time must not be in the past."""

from datetime import datetime, timezone as dt_timezone
from unittest.mock import patch

from django.test import SimpleTestCase

from apps.integrations.api.calendly import _calendly_availability_window

NOW = datetime(2026, 11, 16, 13, 32, 10, 500000, tzinfo=dt_timezone.utc)


@patch('apps.integrations.api.calendly.timezone.now', return_value=NOW)
class CalendlyAvailabilityWindowTests(SimpleTestCase):
    def test_today_start_moves_to_just_after_now(self, _now):
        self.assertEqual(
            _calendly_availability_window('2026-11-16', '2026-11-22'),
            ('2026-11-16T13:33:10Z', '2026-11-22T23:59:59Z'),
        )

    def test_future_range_unchanged(self, _now):
        self.assertEqual(
            _calendly_availability_window('2026-11-17', '2026-11-23'),
            ('2026-11-17T00:00:00Z', '2026-11-23T23:59:59Z'),
        )

    def test_fully_past_range_returns_empty(self, _now):
        self.assertEqual(
            _calendly_availability_window('2026-11-10', '2026-11-15'),
            (None, None),
        )

    def test_invalid_dates(self, _now):
        self.assertIsNone(_calendly_availability_window('16-11-2026', '2026-11-22'))
