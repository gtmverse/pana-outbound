"""Tests for the remaining v3 review items."""

from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import IntegrityError
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.developers.services.tokens import create_workspace_access_token
from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.discover_rank import _price_matches
from apps.events.services.discovery_jobs import fail_stale_discovery_jobs
from apps.events.services.discovery_validate import BlockedDiscoveryURL, discovery_url_is_public, public_http_request
from apps.platform.models.agent import AgentOpsCounter
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.services.agent_notify import bump_counter
from apps.platform.services.service_tokens import create_service_token, ip_allowed
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SsrfTests(TestCase):
    def test_blocked_addresses_are_not_public(self):
        blocked = [
            "http://[::1]/",
            "http://[fd00::1]/",
            "http://[::ffff:127.0.0.1]/",
            "http://100.64.0.1/",
            "http://100.100.100.200/",
            "http://0.0.0.0/",
            "http://2130706433/",
        ]
        for url in blocked:
            self.assertFalse(discovery_url_is_public(url), url)

    def test_redirect_to_cgnat_is_not_requested(self):
        class Redirect:
            status_code = 302
            headers = {"Location": "http://100.64.0.1/secret"}

            def close(self):
                return None

        with patch("apps.events.services.discovery_validate.requests.request", return_value=Redirect()) as request:
            with self.assertRaises(BlockedDiscoveryURL):
                public_http_request("GET", "http://8.8.8.8/start")
        self.assertEqual(request.call_count, 1)
        self.assertNotIn("100.64.0.1", request.call_args.args[1])


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class WebhookUrlAndRoleTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def _admin(self, role, email):
        user = User.objects.create_user(email=email, password="pass12345")
        PlatformAdmin.objects.create(user=user, role=role)
        return user

    def test_webhook_put_rejects_a_private_http_target(self):
        user = self._admin(PlatformAdminRole.ADMIN, "hook-admin@example.com")
        self.client.force_authenticate(user=user)
        response = self.client.put(
            "/api/v1/platform/agent/webhook/",
            {"target_url": "http://127.0.0.1/hook", "enabled": True},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_viewer_cannot_approve_and_outsider_cannot_list(self):
        viewer = self._admin(PlatformAdminRole.VIEWER, "viewer@example.com")
        entry = EventDirectoryEntry.objects.create(
            slug=f"review-{uuid4().hex[:6]}",
            name="Pending Summit",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.AI_DISCOVERY,
        )
        self.client.force_authenticate(user=viewer)
        denied = self.client.post(f"/api/v1/platform/event-directory/review/{entry.id}/approve/", {}, format="json")
        self.assertEqual(denied.status_code, 403)
        outsider = User.objects.create_user(email="outsider@example.com", password="pass12345")
        self.client.force_authenticate(user=outsider)
        listed = self.client.get("/api/v1/platform/event-directory/review/")
        self.assertEqual(listed.status_code, 403)

    @patch("apps.platform.tasks.embed_directory_entry_task.delay")
    def test_approve_and_publish_syncs_the_embedding(self, sync):
        editor = self._admin(PlatformAdminRole.EDITOR, "editor@example.com")
        entry = EventDirectoryEntry.objects.create(
            slug=f"pub-{uuid4().hex[:6]}",
            name="Publish Me",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.EXTERNAL_AGENT,
        )
        self.client.force_authenticate(user=editor)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                f"/api/v1/platform/event-directory/review/{entry.id}/approve/",
                {"publish": True},
                format="json",
            )
        self.assertEqual(response.status_code, 200)
        sync.assert_called_once()

    def test_bad_confidence_filter_is_400(self):
        editor = self._admin(PlatformAdminRole.EDITOR, "conf@example.com")
        self.client.force_authenticate(user=editor)
        response = self.client.get("/api/v1/platform/event-directory/review/?confidence_min=high")
        self.assertEqual(response.status_code, 400)


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class TokenHygieneTests(TestCase):
    def test_cidr_allows_a_matching_address_and_denies_another(self):
        self.assertTrue(ip_allowed("203.0.113.10", ["203.0.113.0/24"]))
        self.assertFalse(ip_allowed("198.51.100.10", ["203.0.113.0/24"]))

    def test_invalid_allowed_ip_is_rejected_on_create(self):
        with self.assertRaises(ValueError):
            create_service_token(
                name="bad",
                scopes=["directory:read"],
                allowed_ips=["not-an-ip"],
                created_by=None,
            )
        user = User.objects.create_user(email="token-admin@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=user, role=PlatformAdminRole.ADMIN)
        client = APIClient()
        client.force_authenticate(user=user)
        response = client.post(
            "/api/v1/platform/agent/tokens/",
            {"name": "bad", "scopes": ["directory:read"], "allowed_ips": ["not-an-ip"]},
            format="json",
        )
        self.assertEqual(response.status_code, 400)


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class PersonalAccessTokenScopeTests(TestCase):
    def test_pat_on_a_platform_route_is_403(self):
        user = User.objects.create_user(email="pat@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=user, role=PlatformAdminRole.ADMIN)
        workspace = Workspace.objects.create(name="PAT home")
        WorkspaceMembership.objects.create(workspace=workspace, user=user, role="admin")
        _record, raw = create_workspace_access_token(workspace=workspace, created_by=user, name="cli")
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {raw}")
        response = client.get("/api/v1/platform/event-directory/")
        self.assertEqual(response.status_code, 403)
        self.assertIn("Personal access tokens", str(response.data))

    def test_pat_on_another_workspaces_route_is_403(self):
        user = User.objects.create_user(email="pat-other@example.com", password="pass12345")
        home = Workspace.objects.create(name="Home")
        other = Workspace.objects.create(name="Other")
        WorkspaceMembership.objects.create(workspace=home, user=user, role="admin")
        _record, raw = create_workspace_access_token(workspace=home, created_by=user, name="cli")
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {raw}")
        response = client.get(f"/api/v1/{other.id}/events/")
        self.assertEqual(response.status_code, 403)


class PriceAndSearchTests(TestCase):
    def test_price_brackets_match_after_normalising(self):
        stored = SimpleNamespace(price_bracket="500--1500")
        hidden = SimpleNamespace(price_bracket="not-publicly-disclosed")
        self.assertTrue(_price_matches(stored, "500-1500"))
        self.assertTrue(_price_matches(hidden, "not-publicly-disclosed"))

    @patch("apps.platform.services.directory_search.refresh_search_vectors")
    def test_save_skips_search_refresh_when_indexed_fields_are_unchanged(self, refresh):
        entry = EventDirectoryEntry.objects.create(
            slug=f"fts-{uuid4().hex[:6]}",
            name="Searchable Summit",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
        )
        refresh.reset_mock()
        entry.url_health = "ok"
        entry.save(update_fields=["url_health", "updated_at"])
        refresh.assert_not_called()

    def test_refresh_directory_search_command_runs(self):
        call_command("refresh_directory_search")


class NextEditionCoverageTests(TestCase):
    @override_settings(EXTERNAL_AGENT_MAINTENANCE_ENABLED=True)
    @patch("apps.platform.services.agent_webhook.emit_next_edition", return_value=False)
    def test_two_runs_cover_one_hundred_fifty_past_rows(self, _emit):
        today = date.today()
        EventDirectoryEntry.objects.bulk_create(
            [
                EventDirectoryEntry(
                    slug=f"past-{index}-{uuid4().hex[:4]}",
                    name=f"Past Event {index}",
                    status=EventDirectoryStatus.PUBLISHED,
                    review_status=DirectoryReviewStatus.APPROVED,
                    schedule_flag="past",
                    start_date=today - timedelta(days=400),
                    end_date=today - timedelta(days=399),
                )
                for index in range(150)
            ]
        )
        from apps.platform.tasks import emit_next_edition_needed

        emit_next_edition_needed()
        emit_next_edition_needed()
        checked = EventDirectoryEntry.objects.filter(next_edition_checked_at__isnull=False).count()
        self.assertEqual(checked, 150)


class CounterAndJobTests(TestCase):
    def test_bump_counter_retries_after_an_integrity_error(self):
        real = AgentOpsCounter.objects.get_or_create
        calls = {"n": 0}

        def flaky(*args, **kwargs):
            calls["n"] += 1
            if calls["n"] == 1:
                raise IntegrityError("race")
            return real(*args, **kwargs)

        with patch("apps.platform.models.agent.AgentOpsCounter.objects.get_or_create", side_effect=flaky):
            bump_counter("webhooks_sent")
        self.assertGreaterEqual(AgentOpsCounter.objects.get(key="webhooks_sent").value, 1)

    def test_stale_queued_job_is_marked_failed(self):
        workspace = Workspace.objects.create(name="Jobs")
        job = DiscoveryJob.objects.create(workspace=workspace, prompt="old", status=DiscoveryJobStatus.QUEUED)
        DiscoveryJob.objects.filter(pk=job.pk).update(created_at=timezone.now() - timedelta(minutes=11))
        fail_stale_discovery_jobs()
        job.refresh_from_db()
        self.assertEqual(job.status, DiscoveryJobStatus.FAILED)

    @patch("apps.platform.services.agent_webhook.deliver_once", side_effect=RuntimeError("down"))
    @patch("apps.platform.services.agent_notify.bump_counter")
    def test_final_webhook_retry_bumps_webhooks_failed(self, bump, _deliver):
        from apps.platform.tasks import deliver_platform_agent_webhook

        deliver_platform_agent_webhook.request.retries = 5
        deliver_platform_agent_webhook.max_retries = 5
        with self.assertRaises(RuntimeError):
            deliver_platform_agent_webhook.run("discovery.thin_results", {"id": str(uuid4())})
        bump.assert_called_with("webhooks_failed")


class CacheAndMigrationTests(TestCase):
    def test_discovery_cache_keys_differ_by_workspace_and_prompt(self):
        from apps.events.services.discovery_jobs import discovery_cache_key

        left = discovery_cache_key("quantum computing events", uuid4())
        right = discovery_cache_key("quantum computing events", uuid4())
        other = discovery_cache_key("space tech summits", uuid4())
        self.assertNotEqual(left, right)
        self.assertNotEqual(left, other)

    def test_migration_source_rule_marks_discovered_drafts_pending(self):
        import importlib

        migration = importlib.import_module("apps.platform.migrations.0013_directory_provenance")
        self.assertEqual(migration._source_for_row({}, "discovered:1", "draft"), "ai_discovery")
        self.assertEqual(migration._source_for_row({}, "wf-item", "published"), "webflow")
        self.assertEqual(migration._source_for_row({}, "", "published"), "admin")

        class _Row:
            def __init__(self, **kwargs):
                self.__dict__.update(kwargs)

        draft = _Row(pk=1, payload={}, source_item_id="discovered:1", status="draft", review_status="")
        live = _Row(pk=2, payload={}, source_item_id="wf", status="published", review_status="")
        updated = {}

        class _Objects:
            def all(self):
                return self

            def iterator(self):
                return iter([draft, live])

            def filter(self, pk=None):
                row = draft if pk == 1 else live

                class _Update:
                    def update(_self, **fields):
                        updated[pk] = fields

                return _Update()

        class _Entry:
            objects = _Objects()

        class _Apps:
            def get_model(self, app, name):
                return _Entry

        migration._mark_published_approved(_Apps(), None)
        self.assertEqual(updated[1]["source"], "ai_discovery")
        self.assertEqual(updated[1]["review_status"], "pending")
        self.assertEqual(updated[2]["review_status"], "approved")


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class GridPublishReviewTests(TestCase):
    def test_patch_publish_of_a_pending_row_sets_approved(self):
        user = User.objects.create_user(email="grid-editor@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=user, role=PlatformAdminRole.EDITOR)
        entry = EventDirectoryEntry.objects.create(
            slug=f"grid-{uuid4().hex[:6]}",
            name="Grid Pending",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.AI_DISCOVERY,
        )
        client = APIClient()
        client.force_authenticate(user=user)
        response = client.patch(
            f"/api/v1/platform/event-directory/{entry.id}/",
            {"status": "published", "slug": entry.slug},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        entry.refresh_from_db()
        self.assertEqual(entry.review_status, DirectoryReviewStatus.APPROVED)
        self.assertEqual(entry.reviewed_by_id, user.id)
        self.assertIsNotNone(entry.reviewed_at)


class WebflowDraftPushTests(TestCase):
    def test_unpublished_rows_are_not_created_and_existing_items_stay_drafts(self):
        from apps.platform.models.event_directory import EventDirectorySheetIntegration
        from apps.platform.services.webflow_cms_sync import sync_directory_entries_to_webflow

        EventDirectoryEntry.objects.create(
            slug=f"draft-{uuid4().hex[:6]}",
            name="Draft Only",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source_item_id="",
        )
        held = EventDirectoryEntry.objects.create(
            slug=f"held-{uuid4().hex[:6]}",
            name="Held Item",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.REJECTED,
            source_item_id="wf-held",
        )
        live = EventDirectoryEntry.objects.create(
            slug=f"live-{uuid4().hex[:6]}",
            name="Live Item",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            source_item_id="wf-live",
        )
        integration = EventDirectorySheetIntegration.objects.create()
        with patch(
            "apps.platform.services.webflow_cms_sync.webflow_config",
            return_value=("token", "col", ""),
        ), patch(
            "apps.platform.services.webflow_cms_sync._request",
            return_value={"sites": [{"id": "site"}]},
        ), patch(
            "apps.platform.services.webflow_cms_sync.list_site_collections",
            return_value=[],
        ), patch(
            "apps.platform.services.webflow_cms_sync.detect_related_collections",
            return_value=("col", {}),
        ), patch(
            "apps.platform.services.webflow_cms_sync.resolve_events_collection_id",
            return_value=("col", "Events"),
        ), patch(
            "apps.platform.services.webflow_cms_sync.ensure_webflow_locale_id",
            return_value="",
        ), patch(
            "apps.platform.services.webflow_cms_sync.sync_related_lookup_collections",
            return_value=({}, {}),
        ), patch(
            "apps.platform.services.webflow_cms_sync.sync_rows_to_webflow",
            return_value={"created": 0, "updated": 0, "errors": []},
        ) as sync_rows:
            sync_directory_entries_to_webflow(integration)
        sent = {row["Events"]: row for row in sync_rows.call_args.args[1]}
        self.assertNotIn("Draft Only", sent)
        self.assertEqual(sent["Held Item"]["Draft"], "true")
        self.assertNotEqual(sent["Live Item"].get("Draft"), "true")
        self.assertEqual(held.source_item_id, "wf-held")
        self.assertEqual(live.status, EventDirectoryStatus.PUBLISHED)


class RejectedRediscoveryTests(TestCase):
    @patch("apps.events.services.discovery_verify.page_text_for_url", return_value="Summit page")
    def test_rejected_draft_keeps_review_status_and_edited_location(self, _page):
        from apps.events.models.discovered_event import DiscoveredEvent, DiscoveredEventStatus
        from apps.events.services.discovered_to_directory import submit_discovered_to_directory

        user = User.objects.create_user(email="finder@example.com", password="pass12345")
        workspace = Workspace.objects.create(name="Find")
        row = DiscoveredEvent.objects.create(
            workspace=workspace,
            dedupe_key=f"dedupe-{uuid4().hex[:8]}",
            event_name="Rejected Summit",
            start_date=date(2027, 6, 1),
            status=DiscoveredEventStatus.SUGGESTED,
        )
        entry = EventDirectoryEntry.objects.create(
            slug=f"rej-{uuid4().hex[:6]}",
            name="Rejected Summit",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.REJECTED,
            source_item_id=f"discovered:{row.id}",
            location="Edited Hall",
        )
        saved, created = submit_discovered_to_directory(row, actor=user)
        saved.refresh_from_db()
        self.assertFalse(created)
        self.assertEqual(saved.id, entry.id)
        self.assertEqual(saved.review_status, DirectoryReviewStatus.REJECTED)
        self.assertEqual(saved.location, "Edited Hall")
        self.assertIn("ai_proposed", saved.payload)

    def test_execute_discovery_job_passes_the_job_user(self):
        user = User.objects.create_user(email="job-user@example.com", password="pass12345")
        workspace = Workspace.objects.create(name="Job user")
        job = DiscoveryJob.objects.create(
            workspace=workspace,
            user=user,
            prompt="niche events",
            force=True,
            curated_count=0,
        )
        from apps.events.services.discovery_jobs import execute_discovery_job

        with patch(
            "apps.events.services.event_discovery.run_prompt_discovery_for_workspace",
            return_value={"created": 0, "updated": 0, "matched_ids": []},
        ) as run, override_settings(DISCOVERY_WORKSPACE_DAILY_LIMIT=100, DISCOVERY_DAILY_COST_CAP_USD=1000):
            execute_discovery_job(job.id)
        self.assertEqual(run.call_args.kwargs.get("user"), user)


class RecallHelperTests(TestCase):
    def test_recall_at_counts_expected_ids_inside_the_window(self):
        from apps.events.management.commands.eval_discover_recall import recall_at

        ranked = ["a", "b", "c", "d"]
        self.assertEqual(recall_at(ranked, ["c", "z"], 10), 0.5)
        self.assertEqual(recall_at(ranked, ["d"], 2), 0.0)
        self.assertEqual(recall_at(ranked, ["d"], 50), 1.0)
