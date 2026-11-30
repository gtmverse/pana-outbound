from datetime import date

from django.test import SimpleTestCase

from apps.platform.services.date_parser import parse_event_dates


class EventDateParserTests(SimpleTestCase):
    def test_legacy_short_range(self):
        start, end, raw = parse_event_dates("Sep 16-18, 2026")
        self.assertEqual(start, date(2026, 9, 16))
        self.assertEqual(end, date(2026, 9, 18))
        self.assertIn("Sep", raw)

    def test_single_day(self):
        start, end, _ = parse_event_dates("July 1, 2026")
        self.assertEqual(start, end)
        self.assertEqual(start, date(2026, 7, 1))

    def test_npd_returns_none(self):
        start, end, _ = parse_event_dates("November 2026(exact dates NPD)")
        self.assertIsNone(start)
        self.assertIsNone(end)

    def test_full_range_both_sides(self):
        start, end, _ = parse_event_dates("Sep 16, 2026 - Sept 18, 2026")
        self.assertEqual(start, date(2026, 9, 16))
        self.assertEqual(end, date(2026, 9, 18))

    def test_full_range_extra_space_before_comma(self):
        start, end, _ = parse_event_dates("Oct 21, 2026 - Oct 22 , 2026")
        self.assertEqual(start, date(2026, 10, 21))
        self.assertEqual(end, date(2026, 10, 22))

    def test_cross_month_range(self):
        start, end, _ = parse_event_dates("Sept 29, 2026 - Oct 1, 2026")
        self.assertEqual(start, date(2026, 9, 29))
        self.assertEqual(end, date(2026, 10, 1))

    def test_en_dash_range(self):
        start, end, _ = parse_event_dates("Jan 27, 2027 – Jan 29, 2027")
        self.assertEqual(start, date(2027, 1, 27))
        self.assertEqual(end, date(2027, 1, 29))

    def test_day_first_european_range(self):
        start, end, _ = parse_event_dates("28 Sep, 2026 – 30 Sep, 2026")
        self.assertEqual(start, date(2026, 9, 28))
        self.assertEqual(end, date(2026, 9, 30))

    def test_zero_padded_days(self):
        start, end, _ = parse_event_dates("Jun 03, 2026 - Jun 04, 2026")
        self.assertEqual(start, date(2026, 6, 3))
        self.assertEqual(end, date(2026, 6, 4))

    def test_month_only_not_day_from_year(self):
        start, end, _ = parse_event_dates("Nov 2026")
        self.assertEqual(start, date(2026, 11, 1))
        self.assertIsNone(end)

    def test_abbreviated_single_day(self):
        start, end, _ = parse_event_dates("Oct 29, 2026")
        self.assertEqual(start, date(2026, 10, 29))
        self.assertEqual(end, date(2026, 10, 29))

    def test_legacy_en_dash_short_range(self):
        start, end, _ = parse_event_dates("June 3–4, 2026")
        self.assertEqual(start, date(2026, 6, 3))
        self.assertEqual(end, date(2026, 6, 4))

    def test_european_day_range_then_month(self):
        start, end, _ = parse_event_dates("9–12 June 2026")
        self.assertEqual(start, date(2026, 6, 9))
        self.assertEqual(end, date(2026, 6, 12))

    def test_european_day_range_spaced(self):
        start, end, _ = parse_event_dates("23 - 24 September, 2026")
        self.assertEqual(start, date(2026, 9, 23))
        self.assertEqual(end, date(2026, 9, 24))

    def test_iso_date(self):
        start, end, _ = parse_event_dates("2026-11-04")
        self.assertEqual(start, date(2026, 11, 4))
        self.assertEqual(end, date(2026, 11, 4))

    def test_iso_date_range(self):
        start, end, _ = parse_event_dates("2026-09-09 – 2026-09-11")
        self.assertEqual(start, date(2026, 9, 9))
        self.assertEqual(end, date(2026, 9, 11))
