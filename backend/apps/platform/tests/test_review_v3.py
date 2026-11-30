"""Tests for the v3 review fixes around ingest, webhooks, and tokens."""

import hashlib
import hmac
from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.services.discovery_validate import PageEvidence
from apps.platform.models.agent import AgentIngestAudit, ServiceToken
from apps.platform.models.event_directory import EventDirectoryEntry
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.services.agent_webhook import emit_thin_results
from apps.platform.services.directory_taxonomy import normalize_taxonomy_value
from apps.platform.services.service_tokens import create_service_token
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


def _page(url="https://example.com/summit"):
    return PageEvidence(url_original=url, title="Summit", text="Summit", text_excerpt="Summit")


@override_settings(
    EXTERNAL_AGENT_INGEST_ENABLED=True,
    EXTERNAL_AGENT_TOKEN_HOURLY_LIMIT=60,
    EXTERNAL_AGENT_TOKEN_HOURLY_EVENT_LIMIT=5000,
    PLATFORM_ADMIN_PORTAL_ENABLED=True,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class IngestAuditTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="audit@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=self.user, role=PlatformAdminRole.ADMIN)
        self.client = APIClient()
        self.record, self.raw = create_service_token(
            name="Audit bot",
            scopes=["directory:ingest", "directory:read"],
            created_by=self.user,
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.raw}")

    def _post(self, key=None, name="Summit", url="https://example.com/summit"):
        headers = {}
        if key is not None:
            headers["HTTP_IDEMPOTENCY_KEY"] = key
        return self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            {"events": [{"name": name, "event_url": url, "start_date": "2027-06-01"}]},
            format="json",
            **headers,
        )

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_sixty_first_ingest_without_a_key_is_rate_limited(self, _fetch):
        AgentIngestAudit.objects.bulk_create(
            [
                AgentIngestAudit(token=self.record, kind="ingest", status="done", http_status=200)
                for _ in range(60)
            ]
        )
        response = self._post()
        self.assertEqual(response.status_code, 429)

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_rate_limited_key_can_be_retried_after_the_window(self, _fetch):
        with override_settings(EXTERNAL_AGENT_TOKEN_HOURLY_LIMIT=1):
            AgentIngestAudit.objects.create(token=self.record, kind="ingest", status="done", http_status=200)
            blocked = self._post(key="K", url="https://example.com/blocked")
            self.assertEqual(blocked.status_code, 429)
            AgentIngestAudit.objects.filter(token=self.record).update(
                created_at=timezone.now() - timedelta(hours=2)
            )
            again = self._post(key="K", url="https://example.com/blocked")
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.data["results"][0]["status"], "created")

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_ingest_exception_returns_500_and_the_key_can_be_retried(self, _fetch):
        with patch("apps.platform.api.agent_views.ingest_event", side_effect=RuntimeError("boom")):
            failed = self._post(key="boom")
        self.assertEqual(failed.status_code, 500)
        row = AgentIngestAudit.objects.get(idempotency_key="boom")
        self.assertEqual(row.status, "failed")
        again = self._post(key="boom")
        self.assertEqual(again.status_code, 200)

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_stale_processing_row_allows_a_retry(self, _fetch):
        stale = AgentIngestAudit.objects.create(
            token=self.record,
            idempotency_key="stale",
            status=AgentIngestAudit.STATUS_PROCESSING,
            request_hash="abc",
        )
        AgentIngestAudit.objects.filter(pk=stale.pk).update(created_at=timezone.now() - timedelta(minutes=11))
        response = self._post(key="stale")
        self.assertEqual(response.status_code, 200)

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_same_key_with_a_different_body_is_422(self, _fetch):
        first = self._post(key="same", name="One", url="https://example.com/one")
        self.assertEqual(first.status_code, 200)
        second = self._post(key="same", name="Two", url="https://example.com/two")
        self.assertEqual(second.status_code, 422)

    def test_fresh_processing_row_is_409(self):
        AgentIngestAudit.objects.create(
            token=self.record,
            idempotency_key="busy",
            status=AgentIngestAudit.STATUS_PROCESSING,
            request_hash="abc",
        )
        response = self._post(key="busy")
        self.assertEqual(response.status_code, 409)

    @patch("apps.platform.api.agent_views.fetch_discovery_page")
    def test_agent_proposed_dates_are_kept_when_the_page_does_not_confirm_them(self, fetch):
        fetch.return_value = PageEvidence(url_original="https://example.com/quiet", title="Other", text="no dates here")
        response = self._post(key="dates", name="Quiet Summit", url="https://example.com/quiet")
        self.assertEqual(response.status_code, 200)
        entry = EventDirectoryEntry.objects.get(name="Quiet Summit")
        self.assertEqual(entry.start_date, date(2027, 6, 1))
        self.assertEqual(entry.payload["agent_proposed"]["start_date"], "2027-06-01")

    def test_malformed_event_types_are_rejected(self):
        response = self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            {"events": [{"name": 12, "event_url": "https://example.com/bad", "sources": "nope"}]},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["results"][0]["status"], "rejected")

    def test_oversized_body_is_413(self):
        with override_settings(EXTERNAL_AGENT_MAX_BODY_BYTES=20):
            response = self.client.post(
                "/api/v1/platform/event-directory/ingest/",
                {"events": [{"name": "Big", "event_url": "https://example.com/big"}]},
                format="json",
            )
        self.assertEqual(response.status_code, 413)
        self.assertTrue(AgentIngestAudit.objects.filter(http_status=413).exists())


@override_settings(
    EXTERNAL_AGENT_INGEST_ENABLED=True,
    PLATFORM_ADMIN_PORTAL_ENABLED=True,
)
class ServiceTokenStatusTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="tokens@example.com", password="pass12345")
        self.client = APIClient()

    def test_invalid_revoked_or_expired_service_token_is_401(self):
        response = self.client.get(
            "/api/v1/platform/event-directory/lookup/",
            HTTP_AUTHORIZATION="Bearer svc_" + "ab" * 24,
        )
        self.assertEqual(response.status_code, 401)
        record, raw = create_service_token(name="gone", scopes=["directory:read"], created_by=self.user)
        record.revoked = True
        record.save(update_fields=["revoked"])
        revoked = self.client.get("/api/v1/platform/event-directory/lookup/", HTTP_AUTHORIZATION=f"Bearer {raw}")
        self.assertEqual(revoked.status_code, 401)
        live, live_raw = create_service_token(name="old", scopes=["directory:read"], created_by=self.user)
        ServiceToken.objects.filter(pk=live.pk).update(expires_at=timezone.now() - timedelta(days=1))
        expired = self.client.get(
            "/api/v1/platform/event-directory/lookup/",
            HTTP_AUTHORIZATION=f"Bearer {live_raw}",
        )
        self.assertEqual(expired.status_code, 401)


class TaxonomySlugTests(TestCase):
    def test_canonical_labels_and_slugs_map_to_themselves(self):
        pairs = {
            "AI & Machine Learning": "ai-and-machine-learning",
            "HR Tech & Future of Work": "hr-tech-and-future-of-work",
            "Climate & Energy Tech": "climate-and-energy-tech",
            "DevOps & Engineering": "devops-and-eng",
            "E-commerce & DTC Consumers": "e-commerce-and-dtc-consumers",
            "Sales & RevOps": "sales-and-revops",
            "$500–$1500": "500--1500",
            "$1500–$3000": "1500--3000",
            "$3000+": "3000",
            "Under $500": "under-500",
            "Free": "free",
            "NPD": "not-publicly-disclosed",
            "Enterprise (500+)": "enterprise-500",
            "Mid-market (51–500)": "mid-market-51-500",
            "SMB (1–50)": "smb-1-50",
            "Mixed / Varies": "mixed-varies",
            "In-person": "in-person",
            "Hybrid": "hybrid",
            "Virtual": "virtual",
        }
        for label, slug in pairs.items():
            field = "price_bracket" if slug in {"500--1500", "1500--3000", "3000", "under-500", "free", "not-publicly-disclosed"} else (
                "audience_segment" if slug.startswith(("enterprise", "mid-market", "smb", "mixed")) else (
                    "format" if slug in {"in-person", "hybrid", "virtual"} else "industry"
                )
            )
            self.assertEqual(normalize_taxonomy_value(label, field=field), slug, label)
            self.assertEqual(normalize_taxonomy_value(slug, field=field), slug, slug)


@override_settings(
    EXTERNAL_AGENT_WEBHOOK_ENABLED=True,
    EXTERNAL_AGENT_WEBHOOK_URL="https://agent.example/hook",
    EXTERNAL_AGENT_WEBHOOK_SECRET="test-secret",
    CACHES={"default": {"BACKEND": "django.core.cache.backends.dummy.DummyCache"}},
)
class DebounceTests(TestCase):
    @patch("apps.platform.tasks.deliver_platform_agent_webhook.delay")
    def test_different_prompts_both_emit_and_the_same_prompt_once_on_dummy_cache(self, delay):
        workspace_id = uuid4()
        first = emit_thin_results(workspace_id=workspace_id, prompt="quantum computing events", known_urls=[])
        other = emit_thin_results(workspace_id=uuid4(), prompt="space tech summits", known_urls=[])
        again = emit_thin_results(workspace_id=workspace_id, prompt="quantum computing events", known_urls=[])
        self.assertTrue(first)
        self.assertTrue(other)
        self.assertFalse(again)
        self.assertEqual(delay.call_count, 2)


@override_settings(
    EXTERNAL_AGENT_WEBHOOK_ENABLED=True,
    EXTERNAL_AGENT_WEBHOOK_URL="https://agent.example/hook",
    EXTERNAL_AGENT_WEBHOOK_SECRET="test-secret",
    EXTERNAL_AGENT_SKIP_AI_DISCOVERY=True,
    OPENAI_API_KEY="",
    DEBUG=True,
    DISCOVER_INTENT_USE_LLM=False,
)
class SkipAiDiscoveryTests(TestCase):
    @patch("apps.events.api.discovery_views._discovery_keys_configured", return_value=True)
    @patch("apps.platform.services.agent_webhook.emit_thin_results", return_value=True)
    def test_skip_flag_emits_webhook_with_an_agent_job(self, emit, _keys):
        from apps.events.models.discovery_job import DiscoveryJob

        user = User.objects.create_user(email="skip@example.com", password="pass12345")
        workspace = Workspace.objects.create(name="Skip")
        WorkspaceMembership.objects.create(workspace=workspace, user=user, role="admin")
        client = APIClient()
        client.force_authenticate(user=user)
        response = client.post(
            f"/api/v1/{workspace.id}/events/discovered/search/",
            {"prompt": "niche events", "include_directory": False, "force": True},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(DiscoveryJob.objects.count(), 1)
        job = DiscoveryJob.objects.get()
        self.assertEqual(job.status, "done")
        self.assertFalse(job.provider_called)
        self.assertTrue(response.data["agent_expected"])
        self.assertEqual(response.data["job_id"], str(job.id))
        emit.assert_called()
        self.assertEqual(str(emit.call_args.kwargs["discovery_job_id"]), str(job.id))


class WebhookDeliveryTests(TestCase):
    @override_settings(
        EXTERNAL_AGENT_WEBHOOK_URL="https://agent.example/hook",
        EXTERNAL_AGENT_WEBHOOK_SECRET="test-secret",
    )
    @patch("apps.events.services.discovery_validate.discovery_url_is_public", return_value=True)
    @patch("apps.platform.services.agent_webhook.requests.post")
    def test_delivery_signs_the_body_retries_500_and_gives_up_on_400(self, post, _public):
        from apps.platform.services.agent_webhook import deliver_once
        from apps.platform.tasks import WebhookGiveUp

        class _Response:
            status_code = 200
            text = "ok"
            content = b"ok"
            headers = {}

            def close(self):
                return None

            def iter_content(self, chunk_size=1):
                return [b"ok"]

        response = _Response()
        post.return_value = response
        deliver_once("discovery.thin_results", {"id": str(uuid4()), "type": "discovery.thin_results", "data": {}})
        headers = post.call_args.kwargs["headers"]
        body = post.call_args.kwargs["data"]
        timestamp = headers["X-Pana-Timestamp"]
        expected = "sha256=" + hmac.new(
            b"test-secret",
            timestamp.encode() + b"." + body,
            hashlib.sha256,
        ).hexdigest()
        self.assertEqual(headers["X-Pana-Signature"], expected)
        response.status_code = 500
        with self.assertRaises(RuntimeError):
            deliver_once("discovery.thin_results", {"id": str(uuid4()), "type": "discovery.thin_results", "data": {}})
        response.status_code = 400
        with self.assertRaises(WebhookGiveUp):
            deliver_once("discovery.thin_results", {"id": str(uuid4()), "type": "discovery.thin_results", "data": {}})

    @override_settings(EXTERNAL_AGENT_WEBHOOK_URL="http://127.0.0.1/hook", EXTERNAL_AGENT_WEBHOOK_SECRET="test-secret")
    @patch("apps.events.services.discovery_validate.discovery_url_is_public", return_value=False)
    @patch("apps.platform.services.agent_webhook.requests.post")
    def test_private_or_http_target_does_not_send(self, post, _public):
        from apps.platform.services.agent_webhook import deliver_once
        from apps.platform.tasks import WebhookGiveUp

        with self.assertRaises(WebhookGiveUp):
            deliver_once("discovery.thin_results", {"id": str(uuid4()), "type": "x", "data": {}})
        post.assert_not_called()
