"""Tests for discovered-event validation and prefill mapping."""

from datetime import date
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from apps.events.services.event_discovery import (
    _is_upcoming_event,
    _is_within_discovery_window,
    _normalize_url,
    _parse_response,
    _validate_row,
    _verify_url_reachable,
    map_payload_to_event_data,
)


class EventDiscoveryMappingTests(SimpleTestCase):
    def test_normalize_url_adds_https_and_strips_markdown(self):
        self.assertEqual(
            _normalize_url("[SaaStr](https://saastr.com/annual)"),
            "https://saastr.com/annual",
        )
        self.assertEqual(_normalize_url("saastr.com/annual"), "https://saastr.com/annual")
        self.assertEqual(_normalize_url("not a url"), "")
        self.assertEqual(_normalize_url("[broken"), "")

    def test_map_payload_omits_ai_match_from_description(self):
        data = map_payload_to_event_data(
            {
                "event_name": "SaaS Summit 2026",
                "event_type": "Summit",
                "icp_fit_reason": "Strong VP/C-suite attendance",
                "event_url": "saastr.com",
                "registration_url": "https://saastr.com/register",
                "notes": "Flagship B2B SaaS event.",
                "start_date": "2026-09-09",
                "end_date": "2026-09-11",
                "image_url": "https://cdn.example.com/hero.jpg",
            },
            "user@example.com",
        )

        self.assertEqual(data["name"], "SaaS Summit 2026")
        self.assertEqual(data["description"], "Flagship B2B SaaS event.")
        self.assertNotIn("[AI match]", data["description"])
        self.assertEqual(data["cover_image"], "https://cdn.example.com/hero.jpg")
        self.assertEqual(
            data["custom_fields_data"]["icp_fit_reason"],
            "Strong VP/C-suite attendance",
        )
        self.assertEqual(data["custom_fields_data"]["discovered_event_type"], "Summit")
        self.assertEqual(
            data["custom_fields_data"]["event_url"],
            "https://saastr.com",
        )
        self.assertEqual(
            data["custom_fields_data"]["registration_url"],
            "https://saastr.com/register",
        )

    def test_is_upcoming_event_allows_ongoing_multi_day(self):
        today = date(2026, 7, 7)
        self.assertTrue(
            _is_upcoming_event(date(2026, 7, 5), date(2026, 7, 10), today=today)
        )
        self.assertFalse(
            _is_upcoming_event(date(2026, 7, 1), date(2026, 7, 6), today=today)
        )
        self.assertTrue(
            _is_upcoming_event(date(2026, 7, 7), None, today=today)
        )
        self.assertFalse(
            _is_upcoming_event(date(2026, 7, 6), None, today=today)
        )

    def test_is_within_discovery_window(self):
        today = date(2026, 7, 7)
        self.assertTrue(_is_within_discovery_window(date(2026, 8, 1), today=today))
        self.assertFalse(_is_within_discovery_window(date(2028, 1, 1), today=today))

    @override_settings(DISCOVERY_PAGE_CORROBORATE=False, DISCOVERY_REQUIRE_SOURCE_URL=False)
    @patch("apps.events.services.event_discovery._discovery_today")
    def test_validate_row_rejects_past_event(self, mock_today):
        mock_today.return_value = date(2026, 7, 7)
        row = _validate_row(
            {
                "event_name": "Old Summit",
                "start_date": "2026-05-01",
                "end_date": "2026-05-03",
                "icp_fit_score": 80,
            }
        )
        self.assertIsNone(row)

    @override_settings(DISCOVERY_PAGE_CORROBORATE=False, DISCOVERY_REQUIRE_SOURCE_URL=False)
    @patch("apps.events.services.event_discovery._discovery_today")
    @patch("apps.events.services.event_discovery._verify_url_reachable")
    def test_validate_row_drops_unreachable_urls(self, mock_verify, mock_today):
        mock_today.return_value = date(2026, 7, 7)

        def verify(url: str) -> bool:
            return url != "https://techcrunch.com/events/disrupt-sf-2026/"

        mock_verify.side_effect = verify
        row = _validate_row(
            {
                "event_name": "Disrupt SF 2026",
                "start_date": "2026-09-15",
                "end_date": "2026-09-17",
                "icp_fit_score": 75,
                "event_url": "https://techcrunch.com/events/disrupt-sf-2026/",
                "registration_url": "https://saastr.com/register",
                "source_citations": [
                    "https://techcrunch.com/events/disrupt-sf-2026/",
                    "https://saastr.com/register",
                ],
            }
        )
        self.assertIsNotNone(row)
        self.assertEqual(row.event_url, "")
        self.assertEqual(row.registration_url, "https://saastr.com/register")
        self.assertEqual(row.source_citations, ["https://saastr.com/register"])

    @patch("apps.events.services.event_discovery._url_http_status")
    def test_verify_url_reachable_treats_404_as_unreachable(self, mock_status):
        mock_status.return_value = 404
        self.assertFalse(_verify_url_reachable("https://example.com/missing"))

    @patch("apps.events.services.event_discovery._url_http_status")
    def test_verify_url_reachable_keeps_url_on_network_error(self, mock_status):
        mock_status.return_value = None
        self.assertTrue(_verify_url_reachable("https://example.com/event"))

    @override_settings(
        DISCOVERY_VERIFY_URLS=False,
        DISCOVERY_PAGE_CORROBORATE=False,
        DISCOVERY_REQUIRE_SOURCE_URL=False,
    )
    @patch("apps.events.services.event_discovery._discovery_today")
    @patch("apps.events.services.event_discovery._verify_url_reachable")
    def test_validate_row_skips_url_verify_when_disabled(
        self, mock_verify, mock_today
    ):
        mock_today.return_value = date(2026, 7, 7)
        row = _validate_row(
            {
                "event_name": "Future Summit",
                "start_date": "2026-09-15",
                "icp_fit_score": 75,
                "event_url": "https://techcrunch.com/events/disrupt-sf-2026/",
            }
        )
        self.assertIsNotNone(row)
        self.assertEqual(
            row.event_url,
            "https://techcrunch.com/events/disrupt-sf-2026/",
        )
        mock_verify.assert_not_called()


class EventDiscoveryParseResponseTests(SimpleTestCase):
    def test_parses_json_array_after_redacted_thinking_block(self):
        raw = (
            "<think>\n"
            "Reasoning about SaaS events in Europe [not json].\n"
            "</think>\n\n"
            '[{"event_name": "SaaStr Annual", "icp_fit_score": 80}]'
        )
        data = _parse_response(raw)
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["event_name"], "SaaStr Annual")

    def test_parses_perplexity_mixed_think_tags(self):
        raw = (
            "\n"
            "Step-by-step analysis.\n"
            "\n"
            '[{"event_name": "FinTech Summit", "icp_fit_score": 70}]'
        )
        data = _parse_response(raw)
        self.assertEqual(data[0]["event_name"], "FinTech Summit")

    def test_parses_events_key_wrapper(self):
        raw = '{"events": [{"event_name": "Wrapped Event", "icp_fit_score": 65}]}'
        data = _parse_response(raw)
        self.assertEqual(data[0]["event_name"], "Wrapped Event")

    def test_raises_when_no_json_array(self):
        with self.assertRaises(ValueError) as ctx:
            _parse_response(
                "<think>\nOnly reasoning, no events.\n</think>"
            )
        self.assertIn("couldn't return events", str(ctx.exception).lower())

    def test_recovers_truncated_json_array(self):
        raw = (
            '[\n'
            '  {"event_name": "Ai4 2026", "icp_fit_score": 80, "start_date": "2026-08-11"},\n'
            '  {"event_name": "Incomplete", "category": '
        )
        data = _parse_response(raw)
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["event_name"], "Ai4 2026")
