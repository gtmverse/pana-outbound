"""AI Discover rows stay visible, and the job finishes before directory drafts."""

from datetime import date
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.discovered_event import DiscoveredEvent, DiscoveredEventStatus
from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.directory_recommend import (
    as_prompt_entry,
    entry_matches_topic_tokens,
    prompt_search_tokens,
)
from apps.events.services.discovery_jobs import (
    create_discovery_job,
    discovery_cache_key,
    execute_discovery_job,
    store_discovery_cache,
)
from apps.events.services.event_discovery import run_prompt_discovery_for_workspace
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


def _row(workspace, **kwargs):
    defaults = {
        "workspace": workspace,
        "dedupe_key": f"row-{uuid4().hex[:10]}",
        "event_name": "Sample Fair",
        "category": "Jewellery / Watches",
        "region": "europe",
        "city": "Vicenza",
        "country": "Italy",
        "start_date": date(2027, 1, 22),
        "end_date": date(2027, 1, 26),
        "status": DiscoveredEventStatus.SUGGESTED,
        "payload": {},
        "fetched_at": timezone.now(),
    }
    defaults.update(kwargs)
    return DiscoveredEvent.objects.create(**defaults)


@override_settings(CACHES=LOCMEM, DISCOVER_INTENT_USE_LLM=False)
class AiPromptResultTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="searcher@example.com", password="pass12345")
        self.workspace = Workspace.objects.create(name="Search")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _job(self, prompt, rows):
        job = DiscoveryJob.objects.create(
            workspace=self.workspace,
            user=self.user,
            prompt=prompt,
            status=DiscoveryJobStatus.DONE,
            result_ids=[str(row.id) for row in rows],
            result_count=len(rows),
        )
        return job

    def _names(self, job):
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{job.id}/"
        )
        self.assertEqual(response.status_code, 200, response.data)
        return response

    def test_jewellery_prompt_keeps_events_that_omit_filler_words(self):
        names = [
            ("Vicenzaoro", "Vicenza"),
            ("Retail Jeweller Festival", "London"),
            ("Bisutex", "Madrid"),
            ("INHORGENTA", "Munich"),
            ("Athens International Jewellery Show", "Athens"),
            ("AMBERIF", "Gdansk"),
        ]
        rows = [
            _row(self.workspace, event_name=name, city=city, category="Jewellery / Watches")
            for name, city in names
        ]
        response = self._names(
            self._job("top jewellery exhibitions in Europe 2027", rows)
        )
        returned = [row["event_name"] for row in response.data["results"]]
        self.assertEqual(sorted(returned), sorted(name for name, _city in names))
        self.assertEqual(response.data["result_count"], 6)
        self.assertEqual(response.data["raw_result_count"], 6)
        self.assertNotIn("top", prompt_search_tokens("top jewellery exhibitions in Europe 2027"))
        self.assertNotIn(
            "exhibitions",
            prompt_search_tokens("top jewellery exhibitions in Europe 2027"),
        )

    def test_fintech_prompt_keeps_a_regtech_event_in_singapore(self):
        kept = _row(
            self.workspace,
            event_name="Global RegTech Summit APAC 2027",
            category="RegTech",
            region="asia",
            city="Singapore",
            country="Singapore",
            start_date=date(2027, 11, 3),
            end_date=date(2027, 11, 4),
        )
        london = _row(
            self.workspace,
            event_name="London Payments Week 2027",
            category="Fintech",
            region="europe",
            city="London",
            country="United Kingdom",
        )
        past = _row(
            self.workspace,
            event_name="Singapore Fintech Past",
            category="Fintech",
            region="asia",
            city="Singapore",
            country="Singapore",
            start_date=date(2024, 1, 1),
            end_date=date(2024, 1, 2),
        )
        dismissed = _row(
            self.workspace,
            event_name="Dismissed Singapore Summit",
            category="Fintech",
            region="asia",
            city="Singapore",
            country="Singapore",
            status=DiscoveredEventStatus.DISMISSED,
        )
        response = self._names(
            self._job(
                "fintech events in Singapore 2027",
                [kept, london, past, dismissed],
            )
        )
        self.assertEqual(
            [row["event_name"] for row in response.data["results"]],
            ["Global RegTech Summit APAC 2027"],
        )
        self.assertEqual(response.data["result_count"], 1)
        self.assertEqual(response.data["raw_result_count"], 4)

    def test_topic_synonyms_cover_spelling_and_regtech(self):
        jewellery = as_prompt_entry(
            SimpleNamespace(
                event_name="Vicenzaoro",
                category="Jewellery / Watches",
                city="Vicenza",
                country="Italy",
                region="europe",
                payload={},
            )
        )
        regtech = as_prompt_entry(
            SimpleNamespace(
                event_name="Global RegTech Summit",
                category="Banking",
                city="Singapore",
                country="Singapore",
                region="asia",
                payload={},
            )
        )
        self.assertTrue(entry_matches_topic_tokens(jewellery, ["jewelry"]))
        self.assertTrue(entry_matches_topic_tokens(regtech, ["fintech"]))


@override_settings(CACHES=LOCMEM, DISCOVER_INTENT_USE_LLM=False)
class DiscoveryJobFinishTests(TestCase):
    def setUp(self):
        cache.clear()
        self.workspace = Workspace.objects.create(name="Jobs")

    def _queued(self, prompt="fintech events in Singapore 2027"):
        return DiscoveryJob.objects.create(
            workspace=self.workspace,
            prompt=prompt,
            status=DiscoveryJobStatus.QUEUED,
            force=True,
        )

    @patch("apps.events.services.discovery_verify.page_text_for_url", side_effect=AssertionError("fetched"))
    @patch("apps.events.tasks.auto_submit_discovered_to_directory_task.delay")
    @patch("apps.events.services.event_discovery.run_prompt_discovery_for_workspace")
    def test_job_is_done_before_directory_submit(self, run, delay, _page):
        row_id = str(uuid4())
        run.return_value = {"matched_ids": [row_id], "provider": "test", "created": 1, "updated": 0}
        job = self._queued()

        def _queued_after_done(**kwargs):
            job.refresh_from_db()
            self.assertEqual(job.status, DiscoveryJobStatus.DONE)
            self.assertEqual(kwargs["matched_ids"], [row_id])

        delay.side_effect = _queued_after_done
        with self.captureOnCommitCallbacks(execute=True):
            execute_discovery_job(job.id)
        self.assertFalse(run.call_args.kwargs.get("auto_submit", True))
        delay.assert_called_once()
        _page.assert_not_called()

    @patch("apps.events.services.discovered_to_directory.auto_submit_matched_to_directory")
    @patch("apps.events.services.event_discovery.upsert_discovered_events", return_value=({"created": 0, "updated": 0}, []))
    @patch("apps.events.services.event_discovery.fetch_discovery_candidates", return_value=([], "test"))
    def test_sync_search_still_auto_submits(self, _fetch, _upsert, auto_submit):
        auto_submit.return_value = {"stats": {}}
        run_prompt_discovery_for_workspace(self.workspace.id, "fintech events in Singapore")
        auto_submit.assert_called_once()

    @patch("apps.events.services.discovery_jobs.cache.set")
    @patch("apps.events.services.event_discovery.run_prompt_discovery_for_workspace")
    def test_empty_results_use_a_short_cache_and_errors_are_not_cached(self, run, cache_set):
        run.return_value = {"matched_ids": [], "provider": "test", "created": 0, "updated": 0}
        empty = self._queued("empty prompt search")
        execute_discovery_job(empty.id)
        self.assertTrue(discovery_cache_key(empty.prompt, self.workspace.id).startswith("discovery-result-v3:"))
        self.assertEqual(cache_set.call_args.args[2], 600)

        cache_set.reset_mock()
        run.side_effect = OSError("dns")
        failed = self._queued("dns prompt search")
        execute_discovery_job(failed.id)
        cache_set.assert_not_called()

    @patch("apps.events.tasks.auto_submit_discovered_to_directory_task.delay")
    @patch("apps.events.services.discovery_jobs.cache.set")
    @patch("apps.events.services.event_discovery.run_prompt_discovery_for_workspace")
    def test_non_empty_results_use_the_day_cache(self, run, cache_set, _delay):
        run.return_value = {
            "matched_ids": [str(uuid4())],
            "provider": "test",
            "created": 1,
            "updated": 0,
        }
        job = self._queued("cached prompt search")
        with self.captureOnCommitCallbacks(execute=True):
            execute_discovery_job(job.id)
        self.assertEqual(cache_set.call_args.args[2], 86400)
        self.assertTrue(cache_set.call_args.args[0].startswith("discovery-result-v3:"))

    @patch("apps.events.tasks.run_discovery_search_job.delay")
    def test_a_running_job_is_reused_for_the_same_prompt(self, delay):
        with self.captureOnCommitCallbacks(execute=True):
            first = create_discovery_job(
                workspace_id=self.workspace.id,
                user=None,
                prompt="fintech events in Singapore 2027",
                curated_count=0,
                force=True,
            )
            second = create_discovery_job(
                workspace_id=self.workspace.id,
                user=None,
                prompt="  Fintech   events in Singapore 2027 ",
                curated_count=0,
                force=True,
            )
        self.assertEqual(first.id, second.id)
        delay.assert_called_once()

    def test_store_discovery_cache_writes_the_v3_key(self):
        store_discovery_cache(
            "fintech events",
            self.workspace.id,
            {"matched_ids": ["abc"], "provider": "test"},
        )
        self.assertIsNotNone(cache.get(discovery_cache_key("fintech events", self.workspace.id)))
        self.assertTrue(
            discovery_cache_key("fintech events", self.workspace.id).startswith("discovery-result-v3:")
        )
