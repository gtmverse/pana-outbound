"""Tests for the v3 review fixes around intent, ranking, and discovery limits."""

from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.discover_intent import keyword_intent
from apps.events.services.directory_recommend import recommend_directory_for_workspace
from apps.events.services.discovery_jobs import execute_discovery_job, limit_error
from apps.platform.models.event_directory import (
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class KeywordIntentCountryTests(TestCase):
    def test_conferences_in_the_us_sets_country(self):
        self.assertEqual(keyword_intent("conferences in the US").countries, ["US"])

    def test_us_tech_conferences_sets_country(self):
        self.assertEqual(keyword_intent("US tech conferences 2027").countries, ["US"])

    def test_show_us_hr_events_is_not_a_country(self):
        self.assertEqual(keyword_intent("show us HR events").countries, [])

    def test_show_top_ai_events_for_us_is_not_a_country(self):
        self.assertEqual(keyword_intent("Show top AI events for us").countries, [])


@override_settings(DISCOVER_INTENT_USE_LLM=False, OPENAI_API_KEY="")
class UnrecognisedTopicSearchTests(TestCase):
    def _entry(self, name, **kwargs):
        return EventDirectoryEntry.objects.create(
            slug=f"{name.lower().replace(' ', '-')}-{uuid4().hex[:6]}",
            name=name,
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            start_date=date.today() + timedelta(days=30),
            end_date=date.today() + timedelta(days=31),
            **kwargs,
        )

    def test_quantum_computing_events_returns_the_matching_summit_first(self):
        match = self._entry("Quantum Computing Summit")
        self._entry("Pasta Expo")
        self._entry("Garden Show")
        rows = recommend_directory_for_workspace(uuid4(), q="quantum computing events", limit=10)
        self.assertTrue(rows)
        self.assertEqual(rows[0]["name"], match.name)
        self.assertNotIn("Pasta Expo", [row["name"] for row in rows])
        self.assertNotIn("Garden Show", [row["name"] for row in rows])

    def test_empty_terms_prompt_returns_no_results(self):
        self._entry("Soonest Summit")
        rows = recommend_directory_for_workspace(uuid4(), q="show me upcoming events", limit=10)
        self.assertEqual(rows, [])


class DiscoveryLimitTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Limit A")
        self.other = Workspace.objects.create(name="Limit B")

    @override_settings(DISCOVERY_DAILY_COST_CAP_USD=0.2, DISCOVERY_ESTIMATED_COST_USD=0.15, DISCOVERY_WORKSPACE_DAILY_LIMIT=100)
    def test_global_cost_cap_counts_jobs_from_every_workspace(self):
        DiscoveryJob.objects.create(workspace=self.workspace, prompt="one", provider_called=True, cost_usd=0.15)
        self.assertIn("cost cap", limit_error(self.other.id))

    def test_failed_provider_run_still_counts(self):
        job = DiscoveryJob.objects.create(workspace=self.workspace, prompt="boom", force=True, curated_count=0)
        with patch(
            "apps.events.services.event_discovery.run_prompt_discovery_for_workspace",
            side_effect=RuntimeError("provider down"),
        ):
            execute_discovery_job(job.id)
        job.refresh_from_db()
        self.assertTrue(job.provider_called)
        self.assertEqual(job.status, DiscoveryJobStatus.FAILED)

    @override_settings(DISCOVERY_WORKSPACE_DAILY_LIMIT=20, DISCOVERY_DAILY_COST_CAP_USD=1000)
    def test_twenty_queued_jobs_block_the_twenty_first(self):
        for index in range(20):
            DiscoveryJob.objects.create(
                workspace=self.workspace,
                prompt=f"queued {index}",
                status=DiscoveryJobStatus.QUEUED,
            )
        self.assertIn("daily AI search limit", limit_error(self.workspace.id))

    @override_settings(
        DISCOVERY_WORKSPACE_DAILY_LIMIT=1,
        DISCOVERY_DAILY_COST_CAP_USD=1000,
        DEBUG=True,
        DISCOVER_INTENT_USE_LLM=False,
        OPENAI_API_KEY="",
        CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
    )
    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=True)
    @patch("apps.events.services.discover_intent.parse_discover_intent", return_value=keyword_intent("fintech"))
    @patch("apps.platform.services.agent_webhook.emit_thin_results", return_value=True)
    @patch(
        "apps.events.services.directory_recommend.recommend_directory_for_workspace",
        return_value=[{"name": "Kept Conference"}],
    )
    def test_limit_response_keeps_directory_results(self, recommend, _emit, _intent, _keys):
        user = User.objects.create_user(email="limit-search@example.com", password="pass12345")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=user, role="admin")
        DiscoveryJob.objects.create(workspace=self.workspace, prompt="used", provider_called=True)
        client = APIClient()
        client.force_authenticate(user=user)
        response = client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/search/",
            {"prompt": "fintech events", "include_directory": True, "force": True},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["directory_results"], [{"name": "Kept Conference"}])
        self.assertEqual(response.data["results"], [])
        self.assertTrue(response.data["ai_error"])
        recommend.assert_called()

    @override_settings(
        DISCOVERY_WORKSPACE_DAILY_LIMIT=1,
        DISCOVERY_DAILY_COST_CAP_USD=1000,
        DEBUG=True,
        OPENAI_API_KEY="",
        CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
    )
    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=True)
    @patch("apps.events.services.directory_recommend.recommend_directory_for_workspace", return_value=[])
    @patch("apps.events.services.event_discovery.run_prompt_discovery_for_workspace")
    def test_sync_path_respects_the_limit(self, run, _recommend, _keys):
        user = User.objects.create_user(email="sync-limit@example.com", password="pass12345")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=user, role="admin")
        DiscoveryJob.objects.create(workspace=self.workspace, prompt="used", provider_called=True)
        client = APIClient()
        client.force_authenticate(user=user)
        response = client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/search/",
            {"prompt": "fintech events", "sync": True, "include_directory": False},
            format="json",
        )
        run.assert_not_called()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["ai_error"])
