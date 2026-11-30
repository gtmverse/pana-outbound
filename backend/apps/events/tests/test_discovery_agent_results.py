"""Customer-facing agent results stay on the search that asked for them."""

from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.discovered_event import DiscoveredEvent
from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.directory_recommend import (
    _serialize_directory_entry,
    recommend_directory_for_workspace,
)
from apps.events.services.discovery_jobs import (
    attach_agent_results,
    create_agent_only_job,
    limit_error,
    mark_agent_delivery_failed,
    time_out_agent_jobs,
)
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.services.agent_notify import notify_searcher_agent_results
from apps.platform.services.agent_webhook import emit_thin_results
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


def _entry(**kwargs):
    slug = kwargs.pop("slug", f"evt-{uuid4().hex[:10]}")
    defaults = {
        "slug": slug,
        "name": "Cyber Summit",
        "status": EventDirectoryStatus.DRAFT,
        "review_status": DirectoryReviewStatus.PENDING,
        "source": DirectoryEntrySource.EXTERNAL_AGENT,
        "event_url": "https://example.com/cyber",
        "industry": "Cybersecurity",
        "start_date": timezone.localdate() + timedelta(days=30),
    }
    defaults.update(kwargs)
    return EventDirectoryEntry.objects.create(**defaults)


@override_settings(
    CACHES=LOCMEM,
    EXTERNAL_AGENT_WEBHOOK_ENABLED=True,
    EXTERNAL_AGENT_WEBHOOK_URL="https://agent.example/hook",
    EXTERNAL_AGENT_WEBHOOK_SECRET="test-secret",
    DISCOVER_INTENT_USE_LLM=False,
    DEBUG=True,
)
class DiscoveryAgentResultTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="searcher@example.com", password="pass12345")
        self.workspace = Workspace.objects.create(name="Search")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.entry = _entry()
        self.job = DiscoveryJob.objects.create(
            workspace=self.workspace,
            user=self.user,
            prompt="cybersecurity events in the US",
            status=DiscoveryJobStatus.DONE,
            provider_called=False,
            agent_expected=True,
            agent_status="pending",
            agent_requested_at=timezone.now(),
            agent_result_ids=[str(self.entry.id)],
        )

    def test_member_sees_a_normal_card_without_a_verification_label(self):
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{self.job.id}/"
        )
        self.assertEqual(response.status_code, 200, response.data)
        card = response.data["agent_results"][0]
        sample = _serialize_directory_entry(
            self.entry,
            score=1,
            vector_score=None,
            is_saved=False,
            match_reasons=["Topic"],
            dates_unparsed=False,
        )
        self.assertEqual(set(card), set(sample))
        self.assertNotIn("verification_label", card)
        self.assertNotIn("ai_pending_verification", card)
        self.assertTrue(response.data["agent_expected"])
        self.assertEqual(response.data["agent_status"], "pending")

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_same_url_hides_a_differently_named_ai_and_agent_copy(self, _embed):
        _entry(
            name="UNLEASH World 2026",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://www.unleash.com/world/?utm=directory",
            start_date=timezone.localdate() + timedelta(days=40),
        )
        agent = _entry(
            name="UNLEASH 2026 Paris",
            event_url="https://unleash.com/world",
        )
        other = _entry(name="Separate Summit", event_url="https://other.example/summit")
        ai = DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=f"unleash-{uuid4().hex[:8]}",
            event_name="Paris HR Forum",
            category="HR",
            country="France",
            city="Paris",
            payload={"event_url": "https://unleash.com/world/"},
        )
        self.job.status = DiscoveryJobStatus.DONE
        self.job.known_urls = []
        self.job.agent_result_ids = [str(agent.id), str(other.id)]
        self.job.result_ids = [str(ai.id)]
        self.job.save(
            update_fields=["status", "known_urls", "agent_result_ids", "result_ids"]
        )
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{self.job.id}/"
        )
        self.assertEqual(response.status_code, 200, response.data)
        agent_names = [row["name"] for row in response.data["agent_results"]]
        ai_names = [row["event_name"] for row in response.data["results"]]
        self.assertNotIn("UNLEASH 2026 Paris", agent_names)
        self.assertIn("Separate Summit", agent_names)
        self.assertNotIn("Paris HR Forum", ai_names)

    @patch("django.utils.timezone.localdate", return_value=date(2026, 10, 2))
    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_a_past_edition_does_not_hide_the_next_one(self, _embed, _today):
        _entry(
            name="Kerala Jewellery International Fair (KJIF) 2026",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://kjif.in/",
            start_date=date(2026, 7, 1),
            end_date=date(2026, 7, 4),
        )
        ai = DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=f"kjif-{uuid4().hex[:8]}",
            event_name="Kerala Jewellery International Fair 2027",
            category="Jewellery",
            country="India",
            city="Kochi",
            start_date=date(2027, 7, 1),
            end_date=date(2027, 7, 4),
            payload={"event_url": "https://www.kjif.in/"},
        )
        self.job.status = DiscoveryJobStatus.DONE
        self.job.prompt = ""
        self.job.known_urls = []
        self.job.agent_result_ids = []
        self.job.result_ids = [str(ai.id)]
        self.job.save(
            update_fields=["status", "prompt", "known_urls", "agent_result_ids", "result_ids"]
        )
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{self.job.id}/"
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIn(
            "Kerala Jewellery International Fair 2027",
            [row["event_name"] for row in response.data["results"]],
        )

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_next_year_with_the_same_url_stays_visible(self, _embed):
        _entry(
            name="UNLEASH World 2026",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://www.unleash.com/world/",
            start_date=timezone.localdate() + timedelta(days=40),
            end_date=timezone.localdate() + timedelta(days=42),
        )
        ai = DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=f"unleash-2027-{uuid4().hex[:8]}",
            event_name="UNLEASH 2027",
            category="HR",
            country="France",
            city="Paris",
            start_date=date(2027, 10, 20),
            end_date=date(2027, 10, 22),
            payload={"event_url": "https://unleash.com/world"},
        )
        self.job.status = DiscoveryJobStatus.DONE
        self.job.prompt = ""
        self.job.known_urls = []
        self.job.agent_result_ids = []
        self.job.result_ids = [str(ai.id)]
        self.job.save(
            update_fields=["status", "prompt", "known_urls", "agent_result_ids", "result_ids"]
        )
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{self.job.id}/"
        )
        self.assertIn("UNLEASH 2027", [row["event_name"] for row in response.data["results"]])

    def test_known_url_and_matching_ai_name_are_omitted(self):
        known = _entry(name="Known Show", event_url="https://example.com/known")
        named = _entry(name="Same Name Summit", event_url="https://example.com/other")
        DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=f"ai-{uuid4().hex[:8]}",
            event_name="Same Name Summit",
            category="Cybersecurity",
            country="USA",
            city="New York",
            payload={"event_url": "https://example.com/ai-copy"},
        )
        ai = DiscoveredEvent.objects.get(event_name="Same Name Summit")
        self.job.known_urls = ["https://www.example.com/known"]
        self.job.agent_result_ids = [str(known.id), str(named.id)]
        self.job.result_ids = [str(ai.id)]
        self.job.save(update_fields=["known_urls", "agent_result_ids", "result_ids"])
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{self.job.id}/"
        )
        names = [row["name"] for row in response.data["agent_results"]]
        self.assertNotIn("Known Show", names)
        self.assertNotIn("Same Name Summit", names)

    def test_another_workspace_cannot_see_the_draft(self):
        other_user = User.objects.create_user(email="other@example.com", password="pass12345")
        other = Workspace.objects.create(name="Other")
        WorkspaceMembership.objects.create(workspace=other, user=other_user, role="admin")
        stranger = APIClient()
        stranger.force_authenticate(user=other_user)
        forbidden = stranger.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{self.job.id}/"
        )
        self.assertEqual(forbidden.status_code, 403)
        missing = stranger.get(f"/api/v1/{other.id}/events/discovery-jobs/{self.job.id}/")
        self.assertEqual(missing.status_code, 404)
        self.assertNotIn(str(self.entry.id), str(missing.data))

    def test_draft_is_absent_from_directory_recommend(self):
        ranked = recommend_directory_for_workspace(self.workspace.id, q="cybersecurity events", limit=20)
        self.assertNotIn(str(self.entry.id), [row["id"] for row in ranked])
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/directory/recommend/?q=cybersecurity"
        )
        self.assertNotIn(str(self.entry.id), str(response.data))

    @override_settings(EXTERNAL_AGENT_RESULT_WAIT_SECONDS=60, EXTERNAL_AGENT_LATE_RESULTS_HOURS=24)
    def test_timeout_still_accepts_a_late_result_until_final(self):
        self.job.agent_requested_at = timezone.now() - timedelta(seconds=120)
        self.job.save(update_fields=["agent_requested_at"])
        self.assertEqual(time_out_agent_jobs(), 1)
        self.job.refresh_from_db()
        self.assertEqual(self.job.agent_status, "timed_out")
        late = _entry(name="Late Summit", event_url="https://example.com/late")
        attached = attach_agent_results(self.job, [late.id], final=False)
        self.assertEqual(attached["agent_status"], "timed_out")
        self.job.refresh_from_db()
        self.assertIn(str(late.id), self.job.agent_result_ids)
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{self.job.id}/"
        )
        self.assertEqual(response.data["agent_status"], "timed_out")
        self.assertIn("Late Summit", [row["name"] for row in response.data["agent_results"]])

    @patch("apps.platform.services.agent_webhook.emit_thin_results", return_value=True)
    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=True)
    def test_limit_error_still_creates_an_agent_job(self, _keys, emit):
        DiscoveryJob.objects.create(
            workspace=self.workspace,
            prompt="used",
            status=DiscoveryJobStatus.QUEUED,
            provider_called=False,
        )
        with override_settings(DISCOVERY_WORKSPACE_DAILY_LIMIT=1, EXTERNAL_AGENT_SKIP_AI_DISCOVERY=False):
            response = self.client.post(
                f"/api/v1/{self.workspace.id}/events/discovered/search/",
                {"prompt": "rare niche", "include_directory": False, "force": True, "curated_count": 0},
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["ai_error"])
        self.assertTrue(response.data["agent_expected"])
        job = DiscoveryJob.objects.get(id=response.data["job_id"])
        self.assertEqual(job.status, DiscoveryJobStatus.DONE)
        self.assertFalse(job.provider_called)
        self.assertEqual(str(emit.call_args.kwargs["discovery_job_id"]), str(job.id))

    @patch("apps.events.tasks.run_discovery_search_job.delay")
    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=True)
    def test_skip_flag_without_a_webhook_still_runs_ai(self, _keys, delay):
        with override_settings(
            EXTERNAL_AGENT_SKIP_AI_DISCOVERY=True,
            EXTERNAL_AGENT_WEBHOOK_ENABLED=False,
        ):
            with self.captureOnCommitCallbacks(execute=True):
                response = self.client.post(
                    f"/api/v1/{self.workspace.id}/events/discovered/search/",
                    {"prompt": "ai still runs", "include_directory": False, "force": True, "curated_count": 0},
                    format="json",
                )
        self.assertEqual(response.status_code, 202, response.data)
        delay.assert_called()
        job = DiscoveryJob.objects.get(id=response.data["job_id"])
        self.assertEqual(job.status, DiscoveryJobStatus.QUEUED)

    @patch("apps.platform.services.agent_webhook.emit_thin_results", return_value=False)
    @override_settings(EXTERNAL_AGENT_SKIP_AI_DISCOVERY=True)
    def test_debounced_search_follows_the_same_workspace_job(self, _emit):
        source_entry = _entry(name="Shared Summit", event_url="https://example.com/shared")
        source = DiscoveryJob.objects.create(
            workspace=self.workspace,
            user=self.user,
            prompt="shared prompt",
            status=DiscoveryJobStatus.DONE,
            agent_expected=True,
            agent_status="pending",
            agent_requested_at=timezone.now(),
            agent_result_ids=[str(source_entry.id)],
        )
        response = self.client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/search/",
            {"prompt": "shared prompt", "include_directory": False, "force": True, "curated_count": 0},
            format="json",
        )
        follower = DiscoveryJob.objects.get(id=response.data["job_id"])
        self.assertEqual(follower.agent_source_job_id, source.id)
        detail = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{follower.id}/"
        )
        self.assertIn("Shared Summit", [row["name"] for row in detail.data["agent_results"]])

    @patch("apps.platform.tasks.deliver_platform_agent_webhook.delay")
    def test_webhook_payload_includes_the_wait_window(self, delay):
        self.assertTrue(
            emit_thin_results(
                workspace_id=self.workspace.id,
                prompt="cybersecurity events in the US",
                known_urls=["https://example.com/known"],
                discovery_job_id=self.job.id,
            )
        )
        data = delay.call_args.args[1]["data"]
        self.assertEqual(data["discovery_job_id"], str(self.job.id))
        self.assertEqual(data["workspace_id"], str(self.workspace.id))
        self.assertIn("cybersecurity", data["prompt"])
        self.assertIn("date_window", data["parsed_intent"])
        self.assertEqual(data["known_event_urls"], ["https://example.com/known"])
        self.assertEqual(data["result_wait_seconds"], 600)
        self.assertTrue(data["respond_by"])
        self.assertTrue(data["accepts_results_until"])

    @patch("apps.platform.tasks.deliver_platform_agent_webhook.delay")
    def test_debounce_is_per_workspace(self, delay):
        other = Workspace.objects.create(name="Second")
        first = emit_thin_results(workspace_id=self.workspace.id, prompt="same prompt", known_urls=[])
        second_workspace = emit_thin_results(workspace_id=other.id, prompt="same prompt", known_urls=[])
        again = emit_thin_results(workspace_id=self.workspace.id, prompt="same prompt", known_urls=[])
        self.assertTrue(first)
        self.assertTrue(second_workspace)
        self.assertFalse(again)
        self.assertEqual(delay.call_count, 2)

    def test_delivery_give_up_marks_a_pending_job_failed(self):
        mark_agent_delivery_failed(
            "discovery.thin_results",
            {"data": {"discovery_job_id": str(self.job.id)}},
        )
        self.job.refresh_from_db()
        self.assertEqual(self.job.agent_status, "failed")
        self.assertIsNotNone(self.job.agent_finished_at)

    @override_settings(EXTERNAL_AGENT_EMAIL_SEARCHER_RESULTS=True)
    @patch("apps.notifications.services.create_notification", return_value=object())
    def test_email_goes_out_once_when_the_searcher_left(self, create_notification):
        fresh = _entry(name="Fresh Summit", event_url="https://example.com/fresh")
        self.job.agent_last_polled_at = timezone.now() - timedelta(seconds=120)
        self.job.agent_result_ids = []
        self.job.save(update_fields=["agent_last_polled_at", "agent_result_ids"])
        with self.captureOnCommitCallbacks(execute=True):
            with patch(
                "apps.platform.tasks.notify_searcher_agent_results_task.delay",
                side_effect=lambda job_id: notify_searcher_agent_results(job_id),
            ):
                attach_agent_results(self.job, [fresh.id])
        create_notification.assert_called_once()
        with self.captureOnCommitCallbacks(execute=True):
            with patch(
                "apps.platform.tasks.notify_searcher_agent_results_task.delay",
                side_effect=lambda job_id: notify_searcher_agent_results(job_id),
            ):
                attach_agent_results(self.job, [uuid4()])
        create_notification.assert_called_once()

    @override_settings(EXTERNAL_AGENT_EMAIL_SEARCHER_RESULTS=False)
    def test_email_stays_off_by_default(self):
        notify_searcher_agent_results(self.job.id)
        self.assertEqual(len(mail.outbox), 0)
        self.job.refresh_from_db()
        self.assertIsNone(self.job.agent_notified_at)

    @override_settings(DISCOVERY_WORKSPACE_DAILY_LIMIT=1)
    def test_agent_only_job_does_not_count_toward_the_daily_limit(self):
        create_agent_only_job(workspace_id=self.workspace.id, user=self.user, prompt="agent only")
        self.assertEqual(limit_error(self.workspace.id), "")
        DiscoveryJob.objects.create(workspace=self.workspace, prompt="queued", status=DiscoveryJobStatus.QUEUED)
        self.assertTrue(limit_error(self.workspace.id))

    def test_owned_event_draft_is_not_returned_in_agent_results(self):
        private = _entry(
            name="Private Listing",
            event_url="https://example.com/private-listing",
            source=DirectoryEntrySource.OWNED_EVENT,
        )
        self.job.agent_result_ids = [str(private.id)]
        self.job.save(update_fields=["agent_result_ids"])
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{self.job.id}/"
        )
        self.assertNotIn("Private Listing", [row["name"] for row in response.data["agent_results"]])

    @patch(
        "apps.events.services.event_discovery.run_prompt_discovery_for_workspace",
        return_value={"created": 0, "updated": 0, "matched_ids": []},
    )
    @patch("apps.platform.services.agent_webhook.emit_thin_results", return_value=True)
    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=True)
    @override_settings(DEBUG=False, PLATFORM_ADMIN_PORTAL_ENABLED=True)
    def test_sync_search_sends_no_job_id(self, _keys, emit, _run):
        from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole

        PlatformAdmin.objects.create(
            user=self.user,
            role=PlatformAdminRole.VIEWER,
            is_active=True,
        )
        response = self.client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/search/",
            {"prompt": "sync search", "sync": True, "force": True, "include_directory": False},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIsNone(emit.call_args.kwargs["discovery_job_id"])

    @patch("apps.events.tasks.run_discovery_search_job.delay")
    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=True)
    @override_settings(
        EXTERNAL_AGENT_SKIP_AI_DISCOVERY=True,
        EXTERNAL_AGENT_WEBHOOK_EVENTS="directory.next_edition_needed",
    )
    def test_skip_flag_still_runs_ai_when_thin_results_are_off(self, _keys, delay):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                f"/api/v1/{self.workspace.id}/events/discovered/search/",
                {"prompt": "thin event off", "include_directory": False, "force": True, "curated_count": 0},
                format="json",
            )
        self.assertEqual(response.status_code, 202, response.data)
        self.assertFalse(response.data["agent_expected"])
        job = DiscoveryJob.objects.get(id=response.data["job_id"])
        self.assertEqual(job.status, DiscoveryJobStatus.QUEUED)
        self.assertFalse(job.agent_expected)
        delay.assert_called_once()

    @patch("apps.platform.services.agent_webhook.emit_thin_results", return_value=False)
    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=False)
    @override_settings(EXTERNAL_AGENT_SKIP_AI_DISCOVERY=True)
    def test_unsent_webhook_clears_the_agent_request(self, _keys, _emit):
        response = self.client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/search/",
            {"prompt": "nothing sent", "include_directory": False, "force": True, "curated_count": 0},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        job = DiscoveryJob.objects.get(id=response.data["job_id"])
        self.assertFalse(job.agent_expected)
        self.assertEqual(job.agent_status, "")
        self.assertIsNone(job.agent_requested_at)
