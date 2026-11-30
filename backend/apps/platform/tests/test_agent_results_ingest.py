"""Agent ingest links results to the Discover search that asked for them."""

from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.discovery_validate import PageEvidence
from apps.platform.models.agent import AgentIngestAudit
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.services.service_tokens import create_service_token
from apps.workspaces.models import Workspace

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
    EXTERNAL_AGENT_INGEST_ENABLED=True,
    EXTERNAL_AGENT_WEBHOOK_ENABLED=True,
    EXTERNAL_AGENT_WEBHOOK_URL="https://agent.example/hook",
    EXTERNAL_AGENT_WEBHOOK_SECRET="test-secret",
    PLATFORM_ADMIN_PORTAL_ENABLED=True,
)
class AgentResultsIngestTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="ingest-agent@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=self.user, role=PlatformAdminRole.ADMIN)
        self.client = APIClient()
        self.record, self.raw = create_service_token(
            name="Grok Bot",
            scopes=["directory:ingest"],
            created_by=self.user,
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.raw}")
        self.workspace = Workspace.objects.create(name="Ingest")
        self.job = DiscoveryJob.objects.create(
            workspace=self.workspace,
            prompt="fintech events",
            status=DiscoveryJobStatus.DONE,
            provider_called=False,
            agent_expected=True,
            agent_status="pending",
            agent_requested_at=timezone.now(),
        )

    def _post(self, payload, **headers):
        return self.client.post(
            "/api/v1/platform/event-directory/ingest/",
            payload,
            format="json",
            **headers,
        )

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_created_draft_is_linked_to_the_job(self, _fetch):
        response = self._post(
            {
                "discovery_job_id": str(self.job.id),
                "events": [{"name": "Acme Summit", "event_url": "https://example.com/acme-summit"}],
            }
        )
        self.assertEqual(response.status_code, 200, response.data)
        created = response.data["results"][0]
        self.assertEqual(created["status"], "created")
        entry = EventDirectoryEntry.objects.get(id=created["id"])
        self.assertEqual(entry.discovery_job_id, self.job.id)
        self.assertEqual(entry.status, EventDirectoryStatus.DRAFT)
        self.assertEqual(entry.review_status, DirectoryReviewStatus.PENDING)
        self.job.refresh_from_db()
        self.assertIn(str(entry.id), self.job.agent_result_ids)
        self.assertEqual(response.data["discovery_job"]["linked_count"], 1)
        self.assertEqual(response.data["discovery_job"]["agent_status"], "pending")

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_published_duplicate_is_linked_and_rejected_duplicate_is_not(self, _fetch):
        published = EventDirectoryEntry.objects.create(
            slug=f"live-{uuid4().hex[:8]}",
            name="Already Listed",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://example.com/already",
        )
        rejected = EventDirectoryEntry.objects.create(
            slug=f"no-{uuid4().hex[:8]}",
            name="Rejected Summit",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.REJECTED,
            event_url="https://example.com/rejected",
        )
        response = self._post(
            {
                "discovery_job_id": str(self.job.id),
                "events": [
                    {"name": "Already Listed", "event_url": "https://www.example.com/already"},
                    {"name": "Rejected Summit", "event_url": "https://example.com/rejected"},
                ],
            }
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.job.refresh_from_db()
        self.assertIn(str(published.id), self.job.agent_result_ids)
        self.assertNotIn(str(rejected.id), self.job.agent_result_ids)
        published.refresh_from_db()
        self.assertIsNone(published.discovery_job_id)
        self.assertEqual(published.status, EventDirectoryStatus.PUBLISHED)

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_another_workspaces_unpublished_listing_is_not_linked(self, _fetch):
        private = EventDirectoryEntry.objects.create(
            slug=f"owned-{uuid4().hex[:8]}",
            name="Private Customer Event",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.OWNED_EVENT,
            event_url="https://example.com/private-owned",
        )
        response = self._post(
            {
                "discovery_job_id": str(self.job.id),
                "events": [
                    {"name": "Private Customer Event", "event_url": "https://example.com/private-owned"}
                ],
            }
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["results"][0]["status"], "duplicate")
        self.job.refresh_from_db()
        self.assertNotIn(str(private.id), self.job.agent_result_ids)
        self.assertEqual(response.data["discovery_job"]["linked_count"], 0)

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_pending_agent_draft_duplicate_is_linked(self, _fetch):
        draft = EventDirectoryEntry.objects.create(
            slug=f"agent-{uuid4().hex[:8]}",
            name="Earlier Agent Draft",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.EXTERNAL_AGENT,
            event_url="https://example.com/agent-draft",
        )
        response = self._post(
            {
                "discovery_job_id": str(self.job.id),
                "events": [
                    {"name": "Earlier Agent Draft", "event_url": "https://example.com/agent-draft"}
                ],
            }
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.job.refresh_from_db()
        self.assertIn(str(draft.id), self.job.agent_result_ids)
        self.assertEqual(response.data["discovery_job"]["linked_count"], 1)
        draft.refresh_from_db()
        self.assertIsNone(draft.discovery_job_id)

    def test_workspace_mismatch_is_audited(self):
        response = self._post(
            {
                "discovery_job_id": str(self.job.id),
                "workspace_id": str(uuid4()),
                "events": [{"name": "Nope", "event_url": "https://example.com/nope"}],
            }
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error"], "discovery_job_id does not belong to this workspace.")
        self.assertFalse(EventDirectoryEntry.objects.filter(name="Nope").exists())
        audit = AgentIngestAudit.objects.filter(token=self.record).latest("created_at")
        self.assertEqual(audit.http_status, 400)

    def test_job_must_be_waiting_and_recent(self):
        idle = DiscoveryJob.objects.create(
            workspace=self.workspace,
            prompt="idle",
            status=DiscoveryJobStatus.DONE,
            agent_expected=False,
        )
        stale = DiscoveryJob.objects.create(
            workspace=self.workspace,
            prompt="stale",
            status=DiscoveryJobStatus.DONE,
            agent_expected=True,
            agent_status="pending",
            agent_requested_at=timezone.now() - timedelta(hours=25),
        )
        idle_response = self._post(
            {"discovery_job_id": str(idle.id), "events": [{"name": "A", "event_url": "https://example.com/a"}]}
        )
        self.assertEqual(idle_response.data["error"], "discovery_job_id is not waiting for agent results.")
        stale_response = self._post(
            {"discovery_job_id": str(stale.id), "events": [{"name": "B", "event_url": "https://example.com/b"}]}
        )
        self.assertEqual(stale_response.data["error"], "discovery_job_id is no longer accepting results.")
        missing = self._post(
            {"discovery_job_id": "not-a-uuid", "events": [{"name": "C", "event_url": "https://example.com/c"}]}
        )
        self.assertEqual(missing.data["error"], "discovery_job_id was not found.")

    def test_empty_final_marks_the_job_done(self):
        done = self._post({"discovery_job_id": str(self.job.id), "events": [], "final": True})
        self.assertEqual(done.status_code, 200, done.data)
        self.job.refresh_from_db()
        self.assertEqual(self.job.agent_status, "done")
        self.assertIsNotNone(self.job.agent_finished_at)
        self.assertEqual(done.data["discovery_job"]["linked_count"], 0)
        missing = self._post({"events": []})
        self.assertEqual(missing.status_code, 400)
        self.assertEqual(missing.data["error"], "events is required.")

    @patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page())
    def test_replay_does_not_duplicate_result_ids(self, _fetch):
        payload = {
            "discovery_job_id": str(self.job.id),
            "events": [{"name": "Acme Summit", "event_url": "https://example.com/acme-summit"}],
        }
        first = self._post(payload, HTTP_IDEMPOTENCY_KEY="same-key")
        second = self._post(payload, HTTP_IDEMPOTENCY_KEY="same-key")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.data["discovery_job"]["linked_count"], first.data["discovery_job"]["linked_count"])
        self.job.refresh_from_db()
        self.assertEqual(len(self.job.agent_result_ids), 1)

    def test_existing_protections_still_apply_with_a_job(self):
        private = self._post(
            {
                "discovery_job_id": str(self.job.id),
                "events": [{"name": "Local", "event_url": "http://127.0.0.1/secret"}],
            }
        )
        self.assertEqual(private.status_code, 200)
        self.assertEqual(private.data["results"][0]["status"], "rejected")
        dns_page = PageEvidence(url_original="https://missing.example/gone", error="dns_error")
        with patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=dns_page):
            dns = self._post(
                {
                    "discovery_job_id": str(self.job.id),
                    "events": [{"name": "Gone", "event_url": "https://missing.example/gone"}],
                }
            )
        self.assertEqual(dns.data["results"][0]["errors"], ["event_url host does not resolve."])
        with override_settings(EXTERNAL_AGENT_TOKEN_HOURLY_LIMIT=1):
            with patch("apps.platform.api.agent_views.fetch_discovery_page", return_value=_page()):
                self._post(
                    {
                        "discovery_job_id": str(self.job.id),
                        "events": [{"name": "Once", "event_url": "https://example.com/once"}],
                    }
                )
                limited = self._post(
                    {
                        "discovery_job_id": str(self.job.id),
                        "events": [{"name": "Twice", "event_url": "https://example.com/twice"}],
                    }
                )
        self.assertEqual(limited.status_code, 429)
        with override_settings(EXTERNAL_AGENT_MAX_BODY_BYTES=20):
            huge = self.client.post(
                "/api/v1/platform/event-directory/ingest/",
                {"discovery_job_id": str(self.job.id), "events": [{"name": "Big", "event_url": "https://example.com/big"}]},
                format="json",
            )
        self.assertEqual(huge.status_code, 413)
