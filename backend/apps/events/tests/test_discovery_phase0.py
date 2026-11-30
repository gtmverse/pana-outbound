"""Discovery validates once, blocks non-public URLs, and drops invented numbers."""

from datetime import date
from unittest.mock import patch

from django.test import SimpleTestCase, TestCase, override_settings

from apps.events.services.discovery_validate import (
    discovery_url_is_public,
    fetch_discovery_page,
)
from apps.events.services.event_discovery import (
    DiscoveredEventRow,
    _validate_row,
    build_discovery_prompt,
    run_prompt_discovery_for_workspace,
)
from apps.workspaces.models import Workspace, WorkspaceICPConfig


class DiscoveryNumberAndUrlTests(SimpleTestCase):
    def test_prompt_does_not_ask_for_invented_budgets(self):
        workspace = Workspace(name="Acme", currency="USD")
        _system, user_prompt = build_discovery_prompt(workspace, None)
        self.assertNotIn('"estimated_budget"', user_prompt)
        self.assertNotIn('"lead_forecast"', user_prompt)
        self.assertNotIn("total_estimated", user_prompt)
        self.assertIn("Do not invent budgets", user_prompt)

    @override_settings(
        DISCOVERY_PAGE_CORROBORATE=False,
        DISCOVERY_REQUIRE_SOURCE_URL=False,
        DISCOVERY_VERIFY_URLS=False,
    )
    @patch("apps.events.services.event_discovery._discovery_today", return_value=date(2026, 7, 1))
    def test_validate_row_drops_unverified_numbers(self, _today):
        row = _validate_row(
            {
                "event_name": "Future Summit",
                "start_date": "2026-11-04",
                "end_date": "2026-11-06",
                "icp_fit_score": 80,
                "estimated_budget": {"total_estimated": 24000, "currency": "USD"},
                "lead_forecast": {"estimated_total_leads": 120},
                "expected_attendance": 9000,
                "booth_pricing": [{"tier": "Startup", "price_usd": 8000}],
            }
        )
        self.assertIsNotNone(row)
        self.assertEqual(row.estimated_budget, {})
        self.assertEqual(row.lead_forecast, {})
        self.assertEqual(row.expected_attendance, 0)
        self.assertEqual(row.booth_pricing, [])

    def test_blocks_private_loopback_link_local_metadata_and_schemes(self):
        blocked = [
            "http://127.0.0.1/latest/meta-data/",
            "http://10.1.2.3/admin",
            "http://192.168.1.5/",
            "http://169.254.169.254/latest/meta-data/",
            "http://169.254.1.1/",
            "file:///etc/passwd",
            "gopher://127.0.0.1/",
            "http://metadata.google.internal/computeMetadata/v1/",
        ]
        for url in blocked:
            self.assertFalse(discovery_url_is_public(url), url)

    @patch("apps.events.services.discovery_validate.socket.getaddrinfo")
    def test_blocks_hostname_that_resolves_to_private_ip(self, mock_gai):
        mock_gai.return_value = [
            (2, 1, 6, "", ("10.1.2.3", 0)),
        ]
        self.assertFalse(discovery_url_is_public("https://evil.example/event"))

    @patch("apps.events.services.discovery_validate.requests.request")
    def test_fetch_does_not_request_blocked_urls(self, mock_request):
        evidence = fetch_discovery_page("http://169.254.169.254/latest/meta-data/")
        self.assertEqual(evidence.error, "blocked_url")
        mock_request.assert_not_called()

    @patch(
        "apps.events.services.discovery_validate.socket.getaddrinfo",
        return_value=[(2, 1, 6, "", ("8.8.8.8", 0))],
    )
    @patch("apps.events.services.discovery_validate.requests.request")
    def test_fetch_does_not_follow_redirect_to_metadata(self, mock_request, _gai):
        redirect = mock_request.return_value
        redirect.status_code = 302
        redirect.headers = {"Location": "http://169.254.169.254/latest/meta-data/"}
        redirect.url = "https://example.com/event"
        evidence = fetch_discovery_page("https://example.com/event")
        self.assertEqual(evidence.error, "blocked_url")
        self.assertEqual(mock_request.call_count, 1)
        requested = mock_request.call_args[0][1]
        self.assertNotIn("169.254.169.254", requested)


@override_settings(
    DISCOVERY_PAGE_CORROBORATE=False,
    DISCOVERY_REQUIRE_SOURCE_URL=False,
    DISCOVERY_VERIFY_URLS=False,
)
class PromptDiscoveryValidatesOnceTests(TestCase):
    @patch(
        "apps.events.services.discovered_to_directory.auto_submit_matched_to_directory",
        return_value={"stats": {}},
    )
    @patch("apps.events.services.event_discovery.fetch_discovery_candidates")
    @patch("apps.events.services.event_discovery._validate_row")
    def test_page_validation_runs_once_per_event(
        self, mock_validate, mock_fetch, _submit
    ):
        workspace = Workspace.objects.create(name="Discover Once")
        raw = {"event_name": "Future Summit"}
        mock_fetch.return_value = ([raw], "test")
        mock_validate.return_value = DiscoveredEventRow(
            event_name="Future Summit",
            start_date=date(2026, 11, 4),
            end_date=date(2026, 11, 5),
            region="",
            category="SaaS",
            event_type="In-person",
            icp_fit_score=80,
            icp_fit_reason="",
            event_url="https://example.com/summit",
            registration_url="",
        )
        stats = run_prompt_discovery_for_workspace(workspace.id, "saas summits")
        self.assertEqual(mock_validate.call_count, 1)
        self.assertEqual(len(stats["matched_ids"]), 1)
        self.assertFalse(WorkspaceICPConfig.objects.filter(workspace=workspace).exists())
