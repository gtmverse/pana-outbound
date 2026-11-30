"""Tests for the v4 review: tokens, ingest, and directory housekeeping."""

import threading
import time
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import connection
from django.test import RequestFactory, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.discovered_event import DiscoveredEvent
from apps.events.services.discover_intent import DiscoverIntent
from apps.events.services.discovered_to_directory import submit_discovered_to_directory
from apps.events.services.discovery_validate import PageEvidence
from apps.platform.authentication import client_ip
from apps.platform.models.agent import AgentIngestAudit
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.services.agent_ingest import AgentEventSerializer, ingest_event, lookup_matches, serializer_errors
from apps.platform.services.service_tokens import create_service_token, parse_expires_at
from apps.platform.services.sheet_sync import run_bulk_sync
from apps.workspaces.models import Workspace

User = get_user_model()


def _page(url="https://example.com/acme-summit", name="Acme Summit"):
    return PageEvidence(
        url_original=url,
        url_final=url,
        title=name,
        text=f"{name} takes place in Berlin in June 2027.",
        text_excerpt=f"{name} Berlin June 2027",
        http_status=200,
    )


@override_settings(TRUSTED_PROXY_COUNT=1)
class ClientIpTests(TestCase):
    def test_trusted_proxy_uses_the_rightmost_forwarded_entry(self):
        factory = RequestFactory()
        two = factory.get("/", HTTP_X_FORWARDED_FOR="1.2.3.4, 203.0.113.5", REMOTE_ADDR="10.0.0.1")
        one = factory.get("/", HTTP_X_FORWARDED_FOR="203.0.113.5", REMOTE_ADDR="10.0.0.1")
        none = factory.get("/", REMOTE_ADDR="10.0.0.8")
        self.assertEqual(client_ip(two), "203.0.113.5")
        self.assertEqual(client_ip(one), "203.0.113.5")
        self.assertEqual(client_ip(none), "10.0.0.8")

    @override_settings(EXTERNAL_AGENT_INGEST_ENABLED=True, PLATFORM_ADMIN_PORTAL_ENABLED=True)
    def test_spoofed_forwarded_for_does_not_match_the_allow_list(self):
        user = User.objects.create_user(email="ip-v4@example.com", password="pass12345")
        _record, raw = create_service_token(
            name="locked",
            scopes=["directory:read"],
            allowed_ips=["203.0.113.5"],
            created_by=user,
        )
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {raw}")
        response = client.get(
            "/api/v1/platform/event-directory/lookup/",
            {"name": "Acme"},
            HTTP_X_FORWARDED_FOR="203.0.113.5, 198.51.100.9",
            REMOTE_ADDR="10.0.0.1",
        )
        self.assertEqual(response.status_code, 401)


class AgentEventFieldTests(TestCase):
    def _valid(self, **extra):
        payload = {
            "name": "Acme Summit",
            "event_url": "https://example.com/acme-summit",
        }
        payload.update(extra)
        serializer = AgentEventSerializer(data=payload)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        return serializer.validated_data

    def test_null_and_blank_optional_fields_are_accepted(self):
        data = self._valid(city=None, start_date="", confidence="")
        self.assertFalse(data["city"])
        self.assertIsNone(data["start_date"])
        self.assertIsNone(data["confidence"])

    def test_long_description_is_truncated(self):
        data = self._valid(description="x" * 3000)
        self.assertEqual(len(data["description"]), 2000)

    def test_bad_evidence_and_name_are_readable(self):
        evidence = serializer_errors(
            {"name": "Acme Summit", "event_url": "https://example.com/acme", "evidence": ["x"]}
        )
        self.assertTrue(any("evidence[0]" in item for item in evidence), evidence)
        name = serializer_errors({"name": 12, "event_url": "https://example.com/acme"})
        self.assertTrue(name)
        self.assertTrue(any(item.startswith("name") for item in name), name)

    @patch("apps.platform.services.agent_ingest.fetch_discovery_page")
    def test_created_description_is_truncated_to_2000(self, fetch):
        fetch.return_value = _page()
        outcome = ingest_event(
            {
                "name": "Acme Summit",
                "event_url": "https://example.com/acme-summit",
                "description": "d" * 3000,
                "city": None,
                "start_date": "",
                "confidence": "",
            },
            discovery_job=None,
        )
        self.assertEqual(outcome["status"], "created", outcome)
        entry = EventDirectoryEntry.objects.get(id=outcome["id"])
        self.assertEqual(len(entry.short_description), 2000)
        self.assertIsNone(entry.start_date)


@override_settings(
    EXTERNAL_AGENT_INGEST_ENABLED=True,
    EXTERNAL_AGENT_TOKEN_HOURLY_LIMIT=5,
    EXTERNAL_AGENT_TOKEN_HOURLY_LOOKUP_LIMIT=600,
    EXTERNAL_AGENT_TOKEN_HOURLY_EVENT_LIMIT=500,
)
class LookupQuotaTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="lookup-v4@example.com", password="pass12345")
        self.record, self.raw = create_service_token(
            name="lookup",
            scopes=["directory:ingest", "directory:read"],
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.raw}")

    def _lookup_rows(self, count):
        AgentIngestAudit.objects.bulk_create(
            [
                AgentIngestAudit(
                    token=self.record,
                    kind="lookup",
                    status=AgentIngestAudit.STATUS_DONE,
                    http_status=200,
                )
                for _ in range(count)
            ]
        )

    @patch("apps.platform.api.agent_views.fetch_discovery_page")
    def test_lookups_do_not_block_ingest(self, fetch):
        fetch.return_value = _page()
        self._lookup_rows(60)
        response = self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            {"events": [{"name": "Acme Summit", "event_url": "https://example.com/acme-summit"}]},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["results"][0]["status"], "created")

    def test_lookup_audit_row_and_hourly_cap(self):
        listed = self.client.get("/api/v1/platform/event-directory/lookup/", {"name": "Nobody"})
        self.assertEqual(listed.status_code, 200, listed.data)
        self.assertTrue(AgentIngestAudit.objects.filter(token=self.record, kind="lookup").exists())
        self._lookup_rows(600)
        blocked = self.client.get("/api/v1/platform/event-directory/lookup/", {"name": "Nobody"})
        self.assertEqual(blocked.status_code, 429)


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class TokenExpiryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="expiry-v4@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=self.user, role=PlatformAdminRole.ADMIN)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_date_input_expires_at_the_end_of_that_day(self):
        response = self.client.post(
            "/api/v1/platform/agent/tokens/",
            {"name": "dated", "scopes": ["directory:read"], "expires_at": "2027-01-31"},
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(response.data["expires_at"].startswith("2027-01-31T23:59:59"))

    def test_garbage_expiry_is_400_and_omitted_is_about_90_days(self):
        garbage = self.client.post(
            "/api/v1/platform/agent/tokens/",
            {"name": "bad", "scopes": ["directory:read"], "expires_at": "garbage"},
            format="json",
        )
        self.assertEqual(garbage.status_code, 400)
        self.assertIn("expires_at", garbage.data["error"])
        omitted = self.client.post(
            "/api/v1/platform/agent/tokens/",
            {"name": "default", "scopes": ["directory:read"]},
            format="json",
        )
        self.assertEqual(omitted.status_code, 201, omitted.data)
        expires = parse_expires_at(omitted.data["expires_at"])
        delta = expires - timezone.now()
        self.assertGreater(delta, timedelta(days=80))
        self.assertLess(delta, timedelta(days=100))


@override_settings(EXTERNAL_AGENT_INGEST_ENABLED=True, EXTERNAL_AGENT_INGEST_TIME_BUDGET_SECONDS=1)
class IngestFailureTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="ingest-v4@example.com", password="pass12345")
        self.record, self.raw = create_service_token(
            name="ingest",
            scopes=["directory:ingest", "directory:read"],
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.raw}")

    def test_one_dns_failure_does_not_fail_the_batch(self):
        def fetch(url):
            if "missing" in url:
                raise OSError("dns")
            return _page(url)

        with patch("apps.platform.api.agent_views.fetch_discovery_page", side_effect=fetch):
            response = self.client.post(
                "/api/v1/platform/event-directory/ingest/",
                {
                    "events": [
                        {"name": "Acme Summit", "event_url": "https://missing.example/gone"},
                        {"name": "Acme Summit", "event_url": "https://example.com/acme-summit"},
                    ]
                },
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        statuses = [row["status"] for row in response.data["results"]]
        self.assertEqual(statuses[0], "rejected")
        self.assertEqual(response.data["results"][0]["errors"], ["page fetch failed"])
        self.assertEqual(statuses[1], "created")
        audit = AgentIngestAudit.objects.filter(token=self.record, kind="ingest").latest("created_at")
        self.assertEqual(audit.status, AgentIngestAudit.STATUS_DONE)

    def test_slow_fetch_returns_before_the_budget(self):
        gate = threading.Event()

        def slow(url):
            gate.wait(8)
            return _page(url)

        started = time.monotonic()
        try:
            with patch("apps.platform.api.agent_views.fetch_discovery_page", side_effect=slow):
                response = self.client.post(
                    "/api/v1/platform/event-directory/ingest/",
                    {"events": [{"name": "Acme Summit", "event_url": "https://example.com/acme-summit"}]},
                    format="json",
                )
            elapsed = time.monotonic() - started
        finally:
            gate.set()
        self.assertLess(elapsed, 3)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["results"][0]["errors"], ["timeout, retry later"])


class DirectoryHousekeepingTests(TestCase):
    def test_name_only_lookup_returns_a_match(self):
        entry = EventDirectoryEntry.objects.create(
            slug=f"acme-{uuid4().hex[:6]}",
            name="Acme Summit",
            event_url="https://example.com/acme-summit",
            status=EventDirectoryStatus.DRAFT,
        )
        matches = lookup_matches(name="Acme Summit")
        self.assertEqual(matches[0]["id"], str(entry.id))

    @patch("apps.platform.services.agent_ingest.fetch_discovery_page")
    def test_duplicate_result_includes_review_status(self, fetch):
        fetch.return_value = _page()
        existing = EventDirectoryEntry.objects.create(
            slug=f"dup-{uuid4().hex[:6]}",
            name="Acme Summit",
            event_url="https://example.com/acme-summit",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
        )
        outcome = ingest_event(
            {"name": "Acme Summit", "event_url": "https://example.com/acme-summit"},
            discovery_job=None,
        )
        self.assertEqual(outcome["status"], "duplicate")
        self.assertEqual(outcome["review_status"], existing.review_status)

    @patch("apps.platform.services.directory_embeddings.sync_embeddings_for_ids")
    @patch("apps.platform.services.directory_embeddings.clear_embeddings_for_ids")
    def test_bulk_update_keeps_published_status_and_shared_urls(self, _clear, _embed):
        user = User.objects.create_user(email="bulk-v4@example.com", password="pass12345")
        published = EventDirectoryEntry.objects.create(
            slug=f"pub-{uuid4().hex[:6]}",
            name="Published Summit",
            event_url="https://example.com/shared",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
        )
        other = EventDirectoryEntry.objects.create(
            slug=f"other-{uuid4().hex[:6]}",
            name="Other Summit",
            event_url="https://example.com/shared",
            status=EventDirectoryStatus.DRAFT,
        )
        stats = run_bulk_sync(
            user=user,
            updates=[{"id": str(published.id), "name": "Published Summit 2027"}],
        )
        published.refresh_from_db()
        self.assertEqual(stats["updated"], 1)
        self.assertEqual(published.status, EventDirectoryStatus.PUBLISHED)
        self.assertEqual(published.name, "Published Summit 2027")
        other.refresh_from_db()
        self.assertEqual(other.event_url, "https://example.com/shared")

    def test_taxonomy_backfill_dry_run_does_not_write(self):
        entry = EventDirectoryEntry.objects.create(
            slug=f"tax-{uuid4().hex[:6]}",
            name="Tax Summit",
            format="In-person",
            status=EventDirectoryStatus.DRAFT,
        )
        call_command("backfill_directory_taxonomy")
        entry.refresh_from_db()
        self.assertEqual(entry.format, "In-person")
        call_command("backfill_directory_taxonomy", "--apply")
        entry.refresh_from_db()
        self.assertEqual(entry.format, "in-person")

    def test_fts_finds_a_new_row(self):
        if connection.vendor != "postgresql":
            self.skipTest("full-text search is Postgres only")
        entry = EventDirectoryEntry.objects.create(
            slug=f"fts-{uuid4().hex[:6]}",
            name="Quantum Orchard Summit",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
        )
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT id FROM event_directory_entries "
                "WHERE search_vector @@ plainto_tsquery('english', %s)",
                ["Quantum Orchard"],
            )
            ids = [str(row[0]) for row in cursor.fetchall()]
        self.assertIn(str(entry.id), ids)

    @patch("apps.events.services.discovery_verify.page_text_for_url", return_value="")
    def test_resubmit_does_not_overwrite_source(self, _page_text):
        workspace = Workspace.objects.create(name="Source Workspace")
        discovered = DiscoveredEvent.objects.create(
            workspace=workspace,
            dedupe_key=f"dedupe-{uuid4().hex[:8]}",
            event_name="Acme Summit",
            payload={"event_url": "https://example.com/acme-summit", "event_name": "Acme Summit"},
        )
        from apps.events.services.discovered_to_directory import _discovered_source_item_id

        existing = EventDirectoryEntry.objects.create(
            slug=f"src-{uuid4().hex[:6]}",
            name="Acme Summit",
            event_url="https://example.com/acme-summit",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.WEBFLOW,
            source_item_id=_discovered_source_item_id(discovered.id),
        )
        submit_discovered_to_directory(discovered)
        existing.refresh_from_db()
        self.assertEqual(existing.source, DirectoryEntrySource.WEBFLOW)

    @override_settings(
        EXTERNAL_AGENT_WEBHOOK_ENABLED=True,
        EXTERNAL_AGENT_WEBHOOK_URL="https://agent.example/hook",
        EXTERNAL_AGENT_WEBHOOK_SECRET="test-secret",
    )
    @patch("apps.platform.tasks.deliver_platform_agent_webhook.delay")
    @patch("apps.events.services.discover_intent.parse_discover_intent")
    def test_thin_results_uses_the_parsed_intent(self, parse_intent, delay):
        from apps.events.api.discovery_views import _emit_thin_results

        parse_intent.return_value = DiscoverIntent(
            topics=[], regions=[], countries=["DE"], cities=[], source="llm"
        )
        workspace = Workspace.objects.create(name="Intent Workspace")
        _emit_thin_results(workspace_id=workspace.id, prompt="events in Germany", rows=[])
        payload = delay.call_args[0][1]
        data = payload.get("data") or payload
        self.assertEqual(data["parsed_intent"]["countries"], ["DE"])

    @override_settings(EXTERNAL_AGENT_MAINTENANCE_ENABLED=True)
    @patch("apps.platform.services.agent_webhook.emit_next_edition", return_value=False)
    def test_checked_only_rows_do_not_touch_updated_at(self, _emit):
        from apps.platform.tasks import emit_next_edition_needed

        entry = EventDirectoryEntry.objects.create(
            slug=f"past-{uuid4().hex[:6]}",
            name="Past Summit",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            schedule_flag="past",
            start_date=timezone.localdate() - timedelta(days=40),
            end_date=timezone.localdate() - timedelta(days=38),
        )
        before = entry.updated_at
        emit_next_edition_needed()
        entry.refresh_from_db()
        self.assertIsNotNone(entry.next_edition_checked_at)
        self.assertEqual(entry.updated_at, before)


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class PublishEmbeddingTests(TestCase):
    def _admin(self):
        user = User.objects.create_user(email=f"pub-{uuid4().hex[:6]}@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=user, role=PlatformAdminRole.EDITOR)
        return user

    @patch("apps.platform.tasks.embed_directory_entry_task.delay")
    def test_bulk_approve_enqueues_one_embedding_per_entry(self, delay):
        user = self._admin()
        entries = [
            EventDirectoryEntry.objects.create(
                slug=f"bulk-{n}-{uuid4().hex[:4]}",
                name=f"Bulk {n}",
                status=EventDirectoryStatus.DRAFT,
                review_status=DirectoryReviewStatus.PENDING,
                source=DirectoryEntrySource.EXTERNAL_AGENT,
            )
            for n in range(2)
        ]
        client = APIClient()
        client.force_authenticate(user=user)
        with self.captureOnCommitCallbacks(execute=True):
            response = client.post(
                "/api/v1/platform/event-directory/review/bulk/",
                {"action": "approve", "publish": True, "ids": [str(entry.id) for entry in entries]},
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(delay.call_count, 2)
