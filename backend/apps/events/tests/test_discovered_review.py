"""Tests for Discover confirm / dismiss review actions."""

from datetime import date
from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase, TestCase, override_settings
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.events.models.discovered_event import DiscoveredEvent, DiscoveredEventStatus
from apps.events.services.event_discovery import (
    confirm_discovered_event,
    dismiss_discovered_event,
    upsert_discovered_events,
)
from apps.workspaces.models import Workspace


User = get_user_model()


class DiscoveredReviewHelpersTests(SimpleTestCase):
    def test_confirm_promotes_validation_to_verified(self):
        row = SimpleNamespace(
            payload={
                "validation": {
                    "status": "needs_review",
                    "issues": [{"code": "date_not_found_on_page"}],
                }
            },
            status=DiscoveredEventStatus.SUGGESTED,
            save=lambda **kwargs: None,
        )
        user = SimpleNamespace(email="reviewer@example.com", pk=1)
        # Patch save to no-op while mutating like the real model.
        saved = {}

        def _save(*, update_fields=None):
            saved["update_fields"] = update_fields
            saved["payload"] = row.payload
            saved["status"] = row.status

        row.save = _save
        confirm_discovered_event(row, user)
        self.assertEqual(row.payload["validation"]["status"], "verified")
        self.assertEqual(row.payload["validation"]["issues"], [])
        self.assertEqual(
            row.payload["validation"]["resolved_issues"],
            [{"code": "date_not_found_on_page"}],
        )
        self.assertEqual(row.payload["validation"]["review"]["action"], "confirmed")
        self.assertEqual(row.payload["validation"]["review"]["previous_status"], "needs_review")
        self.assertIn("payload", saved["update_fields"])

    def test_dismiss_sets_status(self):
        row = SimpleNamespace(
            payload={"validation": {"status": "needs_review"}},
            status=DiscoveredEventStatus.SUGGESTED,
        )
        saved = {}

        def _save(*, update_fields=None):
            saved["update_fields"] = update_fields

        row.save = _save
        dismiss_discovered_event(row, SimpleNamespace(email="a@b.com", pk=2))
        self.assertEqual(row.status, DiscoveredEventStatus.DISMISSED)
        self.assertEqual(row.payload["validation"]["review"]["action"], "dismissed")

    def test_dismiss_converted_raises(self):
        row = SimpleNamespace(
            payload={},
            status=DiscoveredEventStatus.CONVERTED,
            save=lambda **kwargs: None,
        )
        with self.assertRaises(ValueError):
            dismiss_discovered_event(row, SimpleNamespace(email="a@b.com", pk=2))


@override_settings(DISCOVERY_PAGE_CORROBORATE=False, DISCOVERY_REQUIRE_SOURCE_URL=False)
class DiscoveredDismissUpsertTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="discover-review@example.com",
            password="pass12345",
        )
        self.workspace = Workspace.objects.create(name="Review WS")

    @patch("apps.events.services.event_discovery._discovery_today", return_value=date(2026, 9, 28))
    def test_upsert_skips_dismissed(self, _today):
        row = DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=DiscoveredEvent.make_dedupe_key(
                self.workspace.id, "SaaStr AI Annual 2027", date(2027, 5, 11)
            ),
            event_name="SaaStr AI Annual 2027",
            start_date=date(2027, 5, 11),
            status=DiscoveredEventStatus.DISMISSED,
            payload={"event_name": "SaaStr AI Annual 2027"},
            fetched_at=timezone.now(),
        )
        stats, _validated = upsert_discovered_events(
            self.workspace.id,
            [
                {
                    "event_name": "SaaStr AI Annual 2027",
                    "start_date": "2027-05-11",
                    "end_date": "2027-05-12",
                    "icp_fit_score": 90,
                    "event_url": "https://www.saastrannual.com/",
                    "venue": {"city": "San Francisco", "country": "USA"},
                }
            ],
            mark_others_stale=False,
        )
        row.refresh_from_db()
        self.assertEqual(stats["skipped"], 1)
        self.assertEqual(stats["updated"], 0)
        self.assertEqual(row.status, DiscoveredEventStatus.DISMISSED)
