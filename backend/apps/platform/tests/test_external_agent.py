import hashlib
import hmac
from datetime import date
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import RequestFactory, TestCase, override_settings
from rest_framework.request import Request
from rest_framework.test import APIClient

from apps.events.services.discovery_validate import PageEvidence
from apps.platform.models.agent import AgentIngestAudit, ServiceToken
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.services.agent_ingest import untrusted_text
from apps.platform.services.agent_webhook import emit_thin_results, pana_signature
from apps.platform.services.service_tokens import create_service_token
from apps.platform.tasks import emit_next_edition_needed, reverify_published_directory_urls
from apps.users.authentication import PatSkippingJWTAuthentication

User = get_user_model()

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


def _page(url="https://example.com/acme-summit"):
    return PageEvidence(
        url_original=url,
        title="Acme Summit",
        text="Acme Summit takes place in Berlin in June 2027.",
        text_excerpt="Acme Summit Berlin June 2027",
    )


@override_settings(
    CACHES=LOCMEM,
    EXTERNAL_AGENT_WEBHOOK_ENABLED=True,
    EXTERNAL_AGENT_WEBHOOK_URL="https://agent.example/hook",
    EXTERNAL_AGENT_WEBHOOK_SECRET="test-secret",
    EXTERNAL_AGENT_INGEST_ENABLED=True,
    EXTERNAL_AGENT_TOKEN_HOURLY_LIMIT=5,
    PLATFORM_ADMIN_PORTAL_ENABLED=True,
)
class ExternalAgentTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.user = User.objects.create_user(email="agent-admin@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=self.user, role=PlatformAdminRole.ADMIN)
        self.client = APIClient()
        self.record, self.raw = create_service_token(
            name="Grok Bot",
            scopes=["directory:ingest", "directory:read"],
            created_by=self.user,
        )

    def test_signature_covers_timestamp_and_body(self):
        body = b'{"type":"discovery.thin_results"}'
        signature = pana_signature("test-secret", "1700000000", body)
        expected = hmac.new(b"test-secret", b"1700000000." + body, hashlib.sha256).hexdigest()
        self.assertEqual(signature, f"sha256={expected}")

    def test_jwt_skips_service_tokens(self):
        request = Request(RequestFactory().get("/", HTTP_AUTHORIZATION=f"Bearer {self.raw}"))
        self.assertIsNone(PatSkippingJWTAuthentication().authenticate(request))

    def test_service_token_cannot_open_platform_admin(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.raw}")
        response = self.client.get("/api/v1/platform/me/")
        self.assertEqual(response.status_code, 401)

    @patch("apps.platform.tasks.deliver_platform_agent_webhook.delay")
    def test_thin_results_webhook_is_debounced(self, delay):
        workspace_id = uuid4()
        first = emit_thin_results(
            workspace_id=workspace_id,
            prompt="fintech events in Dubai",
            known_urls=["https://example.com/known"],
            discovery_job_id=None,
        )
        second = emit_thin_results(
            workspace_id=workspace_id,
            prompt="fintech events in Dubai",
            known_urls=["https://example.com/known"],
        )
        self.assertTrue(first)
        self.assertFalse(second)
        delay.assert_called_once()
        envelope = delay.call_args.args[1]
        self.assertEqual(envelope["type"], "discovery.thin_results")
        self.assertEqual(envelope["data"]["workspace_id"], str(workspace_id))
        self.assertNotIn("email", envelope["data"])
        self.assertEqual(envelope["data"]["known_event_urls"], ["https://example.com/known"])
        self.assertIn("/event-directory/ingest/", envelope["data"]["callback_url"])

    def test_event_text_is_stripped(self):
        self.assertEqual(untrusted_text("<script>alert(1)</script><b>Hello</b>", 100), "Hello")

    @patch("apps.platform.services.agent_ingest.fetch_discovery_page", return_value=_page())
    def test_ingest_creates_pending_draft_and_is_idempotent(self, _fetch):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.raw}")
        payload = {
            "agent": "grok-bot",
            "events": [
                {
                    "name": "Acme Summit",
                    "event_url": "https://example.com/acme-summit",
                    "start_date": "2027-06-01",
                    "end_date": "2027-06-02",
                    "city": "Berlin",
                    "country": "Germany",
                    "format": "In-person",
                    "industry": "Fintech",
                    "description": "<script>steal()</script>A fintech summit",
                    "confidence": 0.99,
                    "sources": ["https://example.com/acme-summit"],
                    "evidence": [{"url": "https://example.com/acme-summit", "quote": "<b>Berlin</b>"}],
                }
            ],
        }
        first = self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY="batch-1",
        )
        self.assertEqual(first.status_code, 200, first.data)
        created = first.data["results"][0]
        self.assertEqual(created["status"], "created")
        entry = EventDirectoryEntry.objects.get(id=created["id"])
        self.assertEqual(entry.status, EventDirectoryStatus.DRAFT)
        self.assertEqual(entry.review_status, DirectoryReviewStatus.PENDING)
        self.assertEqual(entry.source, DirectoryEntrySource.EXTERNAL_AGENT)
        self.assertNotIn("<script>", entry.short_description)
        self.assertEqual(entry.format, "in-person")
        self.assertNotEqual(entry.confidence, 0.99)
        self.assertIsNotNone(entry.confidence)
        second = self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY="batch-1",
        )
        self.assertEqual(second.status_code, 200)
        self.assertEqual(
            EventDirectoryEntry.objects.filter(source=DirectoryEntrySource.EXTERNAL_AGENT).count(),
            1,
        )
        self.assertEqual(AgentIngestAudit.objects.count(), 1)

    @patch("apps.platform.services.agent_ingest.fetch_discovery_page", return_value=_page())
    def test_duplicate_private_url_scope_and_lookup(self, _fetch):
        EventDirectoryEntry.objects.create(
            slug=f"live-{uuid4().hex[:6]}",
            name="Already Listed",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://example.com/already",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.raw}")
        duplicate = self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            {"events": [{"name": "Already Listed", "event_url": "https://www.example.com/already"}]},
            format="json",
        )
        self.assertEqual(duplicate.data["results"][0]["status"], "duplicate")
        blocked = self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            {"events": [{"name": "Local", "event_url": "http://127.0.0.1/secret"}]},
            format="json",
        )
        self.assertEqual(blocked.data["results"][0]["status"], "rejected")
        _read_only, raw = create_service_token(
            name="Read",
            scopes=["directory:read"],
            created_by=self.user,
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {raw}")
        denied = self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            {"events": [{"name": "Nope", "event_url": "https://example.com/nope"}]},
            format="json",
        )
        self.assertEqual(denied.status_code, 403)
        found = self.client.get("/api/v1/platform/event-directory/lookup/?url=https://example.com/already")
        self.assertEqual(found.status_code, 200)
        self.assertEqual(found.data["matches"][0]["name"], "Already Listed")

    @override_settings(EXTERNAL_AGENT_INGEST_ENABLED=False)
    def test_kill_switch(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.raw}")
        response = self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            {"events": [{"name": "X", "event_url": "https://example.com/x"}]},
            format="json",
        )
        self.assertEqual(response.status_code, 503)

    def test_admin_creates_token_once_and_revokes_it(self):
        self.client.force_authenticate(user=self.user)
        created = self.client.post(
            "/api/v1/platform/agent/tokens/",
            {"name": "Staging bot", "scopes": ["directory:ingest"]},
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        self.assertTrue(created.data["token"].startswith("svc_"))
        listed = self.client.get("/api/v1/platform/agent/tokens/")
        stored = next(row for row in listed.data["results"] if row["id"] == created.data["id"])
        self.assertNotIn("token", stored)
        revoked = self.client.post(f"/api/v1/platform/agent/tokens/{created.data['id']}/revoke/")
        self.assertTrue(revoked.data["revoked"])

    @patch("apps.events.services.discovery_validate.fetch_discovery_page")
    def test_maintenance_jobs_respect_the_flag_then_flag_broken_urls(self, fetch):
        self.assertEqual(reverify_published_directory_urls(), {"skipped": True})
        self.assertEqual(emit_next_edition_needed(), {"skipped": True})
        entry = EventDirectoryEntry.objects.create(
            slug=f"past-{uuid4().hex[:6]}",
            name="Old Summit",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://example.com/old",
            schedule_flag="past",
            start_date=date(2024, 1, 1),
            end_date=date(2024, 1, 2),
        )
        fetch.return_value = PageEvidence(url_original=entry.event_url, error="not_found")
        with override_settings(EXTERNAL_AGENT_MAINTENANCE_ENABLED=True):
            first = reverify_published_directory_urls()
            entry.refresh_from_db()
            self.assertEqual(first["broken"], 0)
            self.assertNotEqual(entry.url_health, "broken")
            result = reverify_published_directory_urls()
        entry.refresh_from_db()
        self.assertEqual(result["broken"], 1)
        self.assertEqual(entry.url_health, "broken")
        self.assertEqual(entry.status, EventDirectoryStatus.PUBLISHED)


class PlatformTaskImportTests(TestCase):
    def test_directory_tasks_and_agent_tasks_import(self):
        import apps.platform.api.views  # noqa: F401
        from apps.platform import tasks
        from project.celery import app as celery_app

        names = [
            "embed_directory_entry_task",
            "backfill_directory_embeddings_task",
            "run_directory_import_async",
            "push_directory_to_webflow_job",
            "run_site_scrape_async",
            "enqueue_push_directory_to_webflow",
            "deliver_platform_agent_webhook",
            "reverify_published_directory_urls",
            "emit_next_edition_needed",
        ]
        for name in names:
            self.assertTrue(callable(getattr(tasks, name)))
        self.assertIn("apps.platform.tasks.run_directory_import_async", celery_app.tasks)


@override_settings(EXTERNAL_AGENT_WEBHOOK_ENABLED=False)
class WebhookStaysOffTests(TestCase):
    def test_disabled_webhook_does_not_queue(self):
        self.assertFalse(
            emit_thin_results(workspace_id=uuid4(), prompt="hr events india", known_urls=[])
        )
