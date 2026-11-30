"""Tests for the v4 review: hostname fetches, DNS failures, and place-only search."""

import socket
import threading
import time
from datetime import date, timedelta
from unittest.mock import MagicMock, patch
from urllib.parse import urlparse
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.test import RequestFactory, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.discovered_event import DiscoveredEvent
from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.discover_intent import keyword_intent
from apps.events.services.discover_rank import rank_directory_prompt
from apps.events.services.discovery_jobs import execute_discovery_job
from apps.events.services.discovery_validate import fetch_discovery_page
from apps.events.services.discovered_to_directory import submit_discovered_to_directory
from apps.events.services.event_discovery import _verify_url_reachable
from apps.platform.authentication import client_ip
from apps.platform.models.agent import AgentIngestAudit
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.services.agent_ingest import AgentEventSerializer, ingest_event, lookup_matches
from apps.platform.services.service_tokens import create_service_token
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()
LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


def _entry(**kwargs):
    name = kwargs.get("name") or "Event"
    slug = kwargs.pop("slug", None) or f"{name.lower().replace(' ', '-')[:40]}-{uuid4().hex[:8]}"
    defaults = {
        "slug": slug,
        "name": name,
        "status": "published",
        "review_status": "approved",
        "start_date": date.today() + timedelta(days=30),
        "end_date": date.today() + timedelta(days=32),
        "payload": {},
    }
    defaults.update(kwargs)
    return EventDirectoryEntry.objects.create(**defaults)


@override_settings(DISCOVER_INTENT_USE_LLM=False, OPENAI_API_KEY="", CACHES=LOCMEM)
class HostnameAndDnsTests(TestCase):
    def test_fetch_keeps_the_hostname_for_https(self):
        def fake_request(method, url, **kwargs):
            self.assertEqual(urlparse(url).hostname, "events.example.com")
            resp = MagicMock()
            resp.status_code = 200
            resp.url = url
            resp.text = "<html><title>Summit</title>hello</html>"
            resp.headers = {}
            return resp

        public = [(None, None, None, None, ("8.8.8.8", 0))]
        with patch("apps.events.services.discovery_validate.socket.getaddrinfo", return_value=public):
            with patch("apps.events.services.discovery_validate.requests.request", side_effect=fake_request):
                evidence = fetch_discovery_page("https://events.example.com/x")
        self.assertTrue(str(evidence.url_final).startswith("https://events.example.com/"))
        self.assertFalse(evidence.error)

    def test_missing_host_is_a_dns_error(self):
        with patch(
            "apps.events.services.discovery_validate.socket.getaddrinfo",
            side_effect=socket.gaierror("no such host"),
        ):
            evidence = fetch_discovery_page("https://missing.example/x")
        self.assertEqual(evidence.error, "dns_error")

    def test_weekly_check_treats_dns_failure_as_unreachable(self):
        with patch("socket.getaddrinfo", side_effect=socket.gaierror("no such host")):
            self.assertFalse(_verify_url_reachable("https://missing.example/x"))


@override_settings(DISCOVER_INTENT_USE_LLM=False, OPENAI_API_KEY="", CACHES=LOCMEM)
class PlaceOnlySearchTests(TestCase):
    def setUp(self):
        cache.clear()
        today = timezone.localdate()
        year = today.year + (1 if today.month == 12 else 0)
        month = 1 if today.month == 12 else today.month + 1
        self.in_window = date(year, month, min(10, 28))
        self.singapore = _entry(name="Singapore Fintech Week", location="Marina Bay, Singapore", start_date=self.in_window, end_date=self.in_window)
        self.london = _entry(name="London Tech Week", location="London, United Kingdom", start_date=self.in_window, end_date=self.in_window)
        self.us_soon = _entry(name="Austin Founders Summit", location="Austin, United States", start_date=self.in_window, end_date=self.in_window)
        self.us_later = _entry(
            name="Austin Founders Summit Later",
            location="Austin, United States",
            start_date=today + timedelta(days=200),
            end_date=today + timedelta(days=202),
        )

    @patch("apps.platform.services.directory_embeddings.search_directory_embeddings", return_value={})
    def test_events_in_singapore_returns_the_singapore_event(self, _vectors):
        names = [row["name"] for row in rank_directory_prompt(None, q="events in Singapore")]
        self.assertIn(self.singapore.name, names)
        self.assertNotIn(self.london.name, names)

    @patch("apps.platform.services.directory_embeddings.search_directory_embeddings", return_value={})
    def test_conferences_in_the_us_next_month_returns_that_window(self, _vectors):
        names = [row["name"] for row in rank_directory_prompt(None, q="conferences in the US next month")]
        self.assertIn(self.us_soon.name, names)
        self.assertNotIn(self.us_later.name, names)
        self.assertNotIn(self.london.name, names)

    def test_place_and_country_prompts_have_no_free_text_terms(self):
        self.assertEqual(keyword_intent("conferences in the US next month").terms, [])
        self.assertEqual(keyword_intent("AI events in India 2027").terms, [])

    @patch("apps.platform.services.directory_embeddings.search_directory_embeddings", return_value={})
    def test_show_me_upcoming_events_stays_empty(self, _vectors):
        self.assertEqual(rank_directory_prompt(None, q="show me upcoming events"), [])

    @patch("apps.platform.services.directory_embeddings.search_directory_embeddings", return_value={})
    def test_short_terms_do_not_match_unrelated_industry_text(self, _vectors):
        retail = _entry(
            name="Retail World",
            industry="Retail",
            short_description="Teams maintain the venue all week",
            location="Paris, France",
        )
        names = [row["name"] for row in rank_directory_prompt(None, q="ai events")]
        self.assertNotIn(retail.name, names)

    @patch("apps.platform.services.directory_embeddings.search_directory_embeddings", return_value={})
    def test_undated_rows_wait_until_dated_results_are_thin(self, _vectors):
        dated = [
            _entry(name=f"Quantum Summit {n}", short_description="quantum computing", location="Berlin")
            for n in range(5)
        ]
        undated = _entry(
            name="Quantum Undated",
            short_description="quantum computing",
            location="Berlin",
            start_date=None,
            end_date=None,
        )
        full = rank_directory_prompt(None, q="quantum computing events", limit=10)
        full_names = [row["name"] for row in full]
        self.assertNotIn(undated.name, full_names)
        for row in dated:
            row.delete()
        thin = rank_directory_prompt(None, q="quantum computing events", limit=10)
        match = next(row for row in thin if row["name"] == undated.name)
        self.assertTrue(match["dates_unparsed"])


class DiscoveryJobDnsTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="DNS Workspace")

    @override_settings(DISCOVERY_WORKSPACE_DAILY_LIMIT=2, DISCOVERY_DAILY_COST_CAP_USD=1000, OPENAI_API_KEY="")
    @patch(
        "apps.events.services.event_discovery.run_prompt_discovery_for_workspace",
        return_value={"matched_ids": [], "created": 0, "updated": 0},
    )
    def test_second_job_is_not_blocked_by_itself(self, _run):
        DiscoveryJob.objects.create(
            workspace=self.workspace,
            prompt="already ran",
            status=DiscoveryJobStatus.DONE,
            provider_called=True,
        )
        job = DiscoveryJob.objects.create(workspace=self.workspace, prompt="fintech events", force=True)
        result = execute_discovery_job(str(job.id))
        job.refresh_from_db()
        self.assertTrue(result.get("ok"))
        self.assertEqual(job.status, DiscoveryJobStatus.DONE)

    @patch(
        "apps.events.services.event_discovery.run_prompt_discovery_for_workspace",
        side_effect=OSError("dns"),
    )
    def test_unresolvable_provider_url_finishes_done(self, _run):
        job = DiscoveryJob.objects.create(workspace=self.workspace, prompt="missing host", force=True)
        execute_discovery_job(str(job.id))
        job.refresh_from_db()
        self.assertEqual(job.status, DiscoveryJobStatus.DONE)
        self.assertNotEqual(job.status, DiscoveryJobStatus.FAILED)


@override_settings(
    DEBUG=True,
    OPENAI_API_KEY="",
    DISCOVER_INTENT_USE_LLM=False,
    DISCOVERY_DAILY_COST_CAP_USD=1000,
    CACHES=LOCMEM,
)
class SyncDiscoveryJobTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Sync Workspace")
        self.user = User.objects.create_user(email="sync-v4@example.com", password="pass12345")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin")

    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=True)
    @patch("apps.events.services.directory_recommend.recommend_directory_for_workspace", return_value=[])
    @patch(
        "apps.events.services.event_discovery.run_prompt_discovery_for_workspace",
        return_value={"matched_ids": [], "created": 0, "updated": 0},
    )
    def test_sync_path_leaves_its_job_done(self, _run, _recommend, _keys):
        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/search/",
            {"prompt": "fintech events", "sync": True, "include_directory": False},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        job = DiscoveryJob.objects.get(workspace=self.workspace, prompt="fintech events")
        self.assertEqual(job.status, DiscoveryJobStatus.DONE)


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class SubmitDirectoryQueuedTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Queue Workspace")
        self.user = User.objects.create_user(email="queue-v4@example.com", password="pass12345")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin")

    @patch("apps.events.tasks.submit_discovered_directory_batch.delay")
    def test_non_eager_response_keeps_the_count_keys(self, delay):
        queued = MagicMock()
        queued.id = "task-42"
        delay.return_value = queued
        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/submit-directory/",
            {"ids": [str(uuid4())]},
            format="json",
        )
        self.assertEqual(response.status_code, 202)
        self.assertTrue(response.data["ok"])
        self.assertTrue(response.data["queued"])
        self.assertEqual(response.data["task_id"], "task-42")
        self.assertEqual(response.data["created"], 0)
        self.assertEqual(response.data["updated"], 0)
        self.assertEqual(response.data["skipped"], 0)
