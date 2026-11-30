"""Unit tests for Phase 1 Discover page corroboration."""

from datetime import date
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from apps.events.services.discovery_validate import (
    STATUS_NEEDS_REVIEW,
    STATUS_REJECTED,
    STATUS_VERIFIED,
    PageEvidence,
    corroborate_candidate,
    extract_dates_from_text,
    extract_page_links,
    name_matches_page,
    resolve_registration_url,
)
from apps.events.services.event_discovery import _validate_row


SAMPLE_HTML = """
<html><head><title>HR Tech India 2026 | Official Site</title></head>
<body>
  <h1>HR Tech India 2026</h1>
  <p>Join us November 18–19, 2026 in Mumbai, India for the leading HR technology conference.</p>
  <p>Register now. Speakers, agenda, sponsors, and venue details.</p>
</body></html>
"""

UNRELATED_HTML = """
<html><head><title>Best HR conferences in India — Blog</title></head>
<body>
  <p>Our roundup of marketing and retail summits for 2026. Register for our newsletter.</p>
</body></html>
"""


class DiscoveryValidateUnitTests(SimpleTestCase):
    def test_extract_dates_month_range(self):
        dates = extract_dates_from_text("November 18–19, 2026 in Mumbai")
        self.assertIn(date(2026, 11, 18), dates)
        self.assertIn(date(2026, 11, 19), dates)

    def test_name_matches_page(self):
        ok, ratio = name_matches_page(
            "HR Tech India 2026",
            "HR Tech India 2026 | Official",
            "Join the conference in Mumbai",
        )
        self.assertTrue(ok)
        self.assertGreaterEqual(ratio, 0.5)

    def test_name_rejects_unrelated_page(self):
        ok, _ = name_matches_page(
            "HR Tech India 2026",
            "Best conferences blog",
            "marketing and retail summits newsletter",
        )
        self.assertFalse(ok)

    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_corroborate_verifies_and_corrects_dates(self, mock_fetch):
        mock_fetch.return_value = PageEvidence(
            url_original="https://hrtechindia.example/2026",
            url_final="https://hrtechindia.example/2026",
            http_status=200,
            title="HR Tech India 2026 | Official Site",
            text=(
                "HR Tech India 2026 Join us November 18–19, 2026 in Mumbai, India "
                "for the leading HR technology conference. Register agenda speakers venue."
            ),
            text_excerpt=(
                "HR Tech India 2026 Join us November 18–19, 2026 in Mumbai, India "
                "for the leading HR technology conference. Register agenda speakers venue."
            ),
            fetched_at="2026-09-28T00:00:00+00:00",
        )
        result = corroborate_candidate(
            event_name="HR Tech India 2026",
            start_date=date(2026, 11, 12),
            end_date=date(2026, 11, 13),
            event_url="https://hrtechindia.example/2026",
            citations=[],
            venue={"city": "Mumbai", "country": "India"},
        )
        self.assertEqual(result.status, STATUS_VERIFIED)
        self.assertEqual(result.start_date, date(2026, 11, 18))
        self.assertEqual(result.end_date, date(2026, 11, 19))
        self.assertIn("start_date", result.corrections)
        self.assertTrue(result.checks.get("name_match"))

    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_corroborate_needs_review_name_mismatch_on_event_page(self, mock_fetch):
        mock_fetch.return_value = PageEvidence(
            url_original="https://blog.example/list",
            url_final="https://blog.example/list",
            http_status=200,
            title="Best HR conferences in India — Blog",
            text="marketing and retail summits newsletter register agenda",
            text_excerpt="marketing and retail summits newsletter register agenda",
            fetched_at="2026-09-28T00:00:00+00:00",
        )
        result = corroborate_candidate(
            event_name="HR Tech India 2026",
            start_date=date(2026, 11, 12),
            end_date=date(2026, 11, 13),
            event_url="https://blog.example/list",
            citations=[],
            venue={"city": "Mumbai"},
        )
        self.assertEqual(result.status, STATUS_NEEDS_REVIEW)
        codes = {i["code"] for i in result.issues}
        self.assertIn("name_not_on_page", codes)

    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_corroborate_rejects_name_mismatch_on_non_event_page(self, mock_fetch):
        mock_fetch.return_value = PageEvidence(
            url_original="https://news.example/story",
            url_final="https://news.example/story",
            http_status=200,
            title="Industry weekly roundup",
            text="stock prices rose amid market volatility and earnings reports",
            text_excerpt="stock prices rose amid market volatility and earnings reports",
            fetched_at="2026-09-28T00:00:00+00:00",
        )
        result = corroborate_candidate(
            event_name="HR Tech India 2026",
            start_date=date(2026, 11, 12),
            end_date=date(2026, 11, 13),
            event_url="https://news.example/story",
            citations=[],
            venue={"city": "Mumbai"},
        )
        self.assertEqual(result.status, STATUS_REJECTED)
        codes = {i["code"] for i in result.issues}
        self.assertIn("name_not_on_page", codes)

    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_corroborate_rejects_missing_source(self, mock_fetch):
        result = corroborate_candidate(
            event_name="HR Tech India 2026",
            start_date=date(2026, 11, 12),
            end_date=None,
            event_url="",
            citations=[],
            venue={},
        )
        self.assertEqual(result.status, STATUS_REJECTED)
        mock_fetch.assert_not_called()

    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_corroborate_needs_review_when_dates_missing(self, mock_fetch):
        mock_fetch.return_value = PageEvidence(
            url_original="https://hrtechindia.example/",
            url_final="https://hrtechindia.example/",
            http_status=200,
            title="HR Tech India",
            text="HR Tech India conference register speakers agenda venue sponsorship",
            text_excerpt="HR Tech India conference register speakers agenda venue sponsorship",
            fetched_at="2026-09-28T00:00:00+00:00",
        )
        result = corroborate_candidate(
            event_name="HR Tech India",
            start_date=date(2026, 11, 18),
            end_date=date(2026, 11, 19),
            event_url="https://hrtechindia.example/",
            citations=[],
            venue={"city": "Mumbai"},
        )
        self.assertEqual(result.status, STATUS_NEEDS_REVIEW)
        codes = {i["code"] for i in result.issues}
        self.assertIn("date_not_found_on_page", codes)

    def test_resolve_registration_clears_unlinked_claim(self):
        kept, correction, ok = resolve_registration_url(
            claimed="https://www.saastrannual.com/register",
            event_url="https://www.saastrannual.com/",
            page_links=[
                "https://www.saastrannual.com/agenda",
                "https://www.saastrannual.com/speakers",
            ],
        )
        self.assertEqual(kept, "")
        self.assertFalse(ok)
        self.assertEqual(correction.get("reason"), "not_linked_from_event_page")

    def test_resolve_registration_keeps_page_linked_ticket(self):
        kept, correction, ok = resolve_registration_url(
            claimed="https://www.saastrannual.com/register",
            event_url="https://www.saastrannual.com/",
            page_links=[
                "https://www.saastrannual.com/register",
                "https://www.saastrannual.com/agenda",
            ],
        )
        self.assertEqual(kept, "https://www.saastrannual.com/register")
        self.assertTrue(ok)
        self.assertIsNone(correction)

    def test_resolve_registration_replaces_with_page_candidate(self):
        kept, correction, ok = resolve_registration_url(
            claimed="https://www.saastrannual.com/register",
            event_url="https://www.saastrannual.com/",
            page_links=[
                "https://tickets.example.com/saastr/buy",
                "https://www.saastrannual.com/agenda",
            ],
        )
        self.assertEqual(kept, "https://tickets.example.com/saastr/buy")
        self.assertTrue(ok)
        self.assertEqual(correction.get("to"), kept)

    def test_extract_page_links_absolutizes(self):
        html = '<a href="/register">Buy</a><a href="https://other.example/x">x</a>'
        links = extract_page_links(html, "https://www.saastrannual.com/")
        self.assertIn("https://www.saastrannual.com/register", links)
        self.assertIn("https://other.example/x", links)

    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_corroborate_clears_hallucinated_registration_url(self, mock_fetch):
        mock_fetch.return_value = PageEvidence(
            url_original="https://www.saastrannual.com/",
            url_final="https://www.saastrannual.com/",
            http_status=200,
            title="SaaStr AI Annual 2027",
            text=(
                "SaaStr AI Annual 2027 May 11-12, 2027 San Francisco USA "
                "conference register agenda speakers venue"
            ),
            text_excerpt=(
                "SaaStr AI Annual 2027 May 11-12, 2027 San Francisco USA "
                "conference register agenda speakers venue"
            ),
            links=["https://www.saastrannual.com/agenda"],
            fetched_at="2026-09-28T00:00:00+00:00",
        )
        result = corroborate_candidate(
            event_name="SaaStr AI Annual 2027",
            start_date=date(2027, 5, 11),
            end_date=date(2027, 5, 12),
            event_url="https://www.saastrannual.com/",
            citations=[],
            venue={"city": "San Francisco", "country": "USA"},
            registration_url="https://www.saastrannual.com/register",
        )
        self.assertEqual(result.status, STATUS_VERIFIED)
        self.assertEqual(result.registration_url, "")
        codes = {i["code"] for i in result.issues}
        self.assertIn("registration_url_unverified", codes)


@override_settings(DISCOVERY_PAGE_CORROBORATE=True, DISCOVERY_REQUIRE_SOURCE_URL=True)
class DiscoveryValidateRowIntegrationTests(SimpleTestCase):
    @patch("apps.events.services.event_discovery._discovery_today")
    @patch("apps.events.services.event_discovery._verify_url_reachable", return_value=True)
    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_validate_row_applies_date_corrections(
        self, mock_fetch, _mock_verify, mock_today
    ):
        mock_today.return_value = date(2026, 9, 28)
        mock_fetch.return_value = PageEvidence(
            url_original="https://hrtechindia.example/2026",
            url_final="https://hrtechindia.example/2026",
            http_status=200,
            title="HR Tech India 2026",
            text=(
                "HR Tech India 2026 November 18–19, 2026 Mumbai India "
                "conference register agenda speakers venue"
            ),
            text_excerpt=(
                "HR Tech India 2026 November 18–19, 2026 Mumbai India "
                "conference register agenda speakers venue"
            ),
            fetched_at="2026-09-28T00:00:00+00:00",
        )
        row = _validate_row(
            {
                "event_name": "HR Tech India 2026",
                "start_date": "2026-11-12",
                "end_date": "2026-11-13",
                "icp_fit_score": 80,
                "event_url": "https://hrtechindia.example/2026",
                "venue": {"city": "Mumbai", "country": "India", "region": "asia"},
            }
        )
        self.assertIsNotNone(row)
        self.assertEqual(row.start_date, date(2026, 11, 18))
        self.assertEqual(row.end_date, date(2026, 11, 19))
        self.assertEqual(row.validation.get("status"), STATUS_VERIFIED)
        self.assertIn("start_date", row.validation.get("corrections") or {})

    @patch("apps.events.services.event_discovery._discovery_today")
    @patch("apps.events.services.event_discovery._verify_url_reachable", return_value=True)
    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_validate_row_rejects_hallucinated_event(
        self, mock_fetch, _mock_verify, mock_today
    ):
        mock_today.return_value = date(2026, 9, 28)
        mock_fetch.return_value = PageEvidence(
            url_original="https://blog.example/list",
            url_final="https://blog.example/list",
            http_status=200,
            title="Top lists",
            text="newsletter marketing retail register",
            text_excerpt="newsletter marketing retail register",
            fetched_at="2026-09-28T00:00:00+00:00",
        )
        row = _validate_row(
            {
                "event_name": "Completely Fake HR Expo 2026",
                "start_date": "2026-11-12",
                "icp_fit_score": 90,
                "event_url": "https://blog.example/list",
            }
        )
        self.assertIsNone(row)

    @override_settings(DISCOVERY_REQUIRE_SOURCE_URL=True, DISCOVERY_PAGE_CORROBORATE=False)
    @patch("apps.events.services.event_discovery._discovery_today")
    def test_validate_row_requires_source_url(self, mock_today):
        mock_today.return_value = date(2026, 9, 28)
        row = _validate_row(
            {
                "event_name": "No Link Summit",
                "start_date": "2026-11-12",
                "icp_fit_score": 80,
            }
        )
        self.assertIsNone(row)
