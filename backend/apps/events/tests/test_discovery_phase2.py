from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.discovery_jobs import (
    create_discovery_job,
    discovery_cache_key,
    execute_discovery_job,
    limit_error,
    store_discovery_cache,
)
from apps.events.services.discovery_verify import (
    apply_verified_values,
    find_directory_duplicate,
    names_similar,
    normalize_event_url,
    verification_from_page,
)
from apps.events.services.directory_recommend import recommend_directory_for_workspace
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.workspaces.models import Workspace

User = get_user_model()


class DiscoveryVerifyTests(TestCase):
    def test_page_checks_keep_unconfirmed_dates(self):
        page = "SaaStr Annual takes place in San Mateo on May 11, 2027."
        report = verification_from_page(
            name="SaaStr Annual",
            start=date(2027, 5, 11),
            end=date(2027, 5, 12),
            location="San Mateo",
            page_text=page,
        )
        self.assertTrue(report["checks"]["name"])
        self.assertTrue(report["checks"]["dates"])
        self.assertTrue(report["checks"]["location"])
        self.assertGreaterEqual(report["confidence"], 0.67)

        empty = verification_from_page(
            name="Invented Expo",
            start=date(2027, 1, 1),
            end=None,
            location="Nowhere",
            page_text="",
        )
        fields = apply_verified_values(
            {
                "name": "Invented Expo",
                "start_date": date(2027, 1, 1),
                "end_date": None,
                "event_dates_raw": "2027-01-01",
                "location": "Nowhere",
                "event_url": "https://example.com/expo",
            },
            empty,
        )
        self.assertEqual(fields["start_date"], date(2027, 1, 1))
        self.assertEqual(fields["location"], "Nowhere")
        self.assertEqual(fields["confidence"], 0)
        self.assertFalse(empty["checks"]["dates"])

    def test_dedupes_by_url_and_by_name_year_city(self):
        self.assertEqual(
            normalize_event_url("https://www.Example.com/events/"),
            "example.com/events",
        )
        self.assertEqual(normalize_event_url("N/A"), "")
        self.assertEqual(normalize_event_url("none"), "")
        self.assertEqual(normalize_event_url("mailto:a@b.com"), "")
        self.assertEqual(
            normalize_event_url("https://unleash.com:8443/world"),
            "unleash.com/world",
        )
        self.assertNotEqual(
            normalize_event_url("https://ex.com/2026"),
            normalize_event_url("https://ex.com/2027"),
        )
        self.assertTrue(names_similar("Talent Summit India", "Talent Summit"))
        EventDirectoryEntry.objects.create(
            slug=f"talent-{uuid4().hex[:6]}",
            name="Talent Summit India",
            status="published",
            event_url="https://www.example.com/talent",
            location="Mumbai, India",
            normalized_city="Mumbai",
            start_date=date(2026, 8, 1),
        )
        by_url = find_directory_duplicate(
            name="Other",
            event_url="https://example.com/talent/",
            start=date(2026, 8, 1),
            city="Mumbai",
        )
        self.assertEqual(by_url.name, "Talent Summit India")
        by_fuzzy = find_directory_duplicate(
            name="Talent Summit India 2026",
            event_url="",
            start=date(2026, 9, 1),
            city="Mumbai",
        )
        self.assertEqual(by_fuzzy.name, "Talent Summit India")


class DiscoverySearchGateTests(TestCase):
    def test_pending_rows_stay_out_of_customer_search(self):
        EventDirectoryEntry.objects.create(
            slug=f"pending-{uuid4().hex[:6]}",
            name="Secret AI Summit",
            status="published",
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.AI_DISCOVERY,
            location="Berlin",
            industry="ai",
            start_date=date.today() + timedelta(days=20),
            end_date=date.today() + timedelta(days=21),
        )
        visible = EventDirectoryEntry.objects.create(
            slug=f"live-{uuid4().hex[:6]}",
            name="Public AI Summit",
            status="published",
            review_status=DirectoryReviewStatus.APPROVED,
            location="Berlin",
            industry="ai",
            start_date=date.today() + timedelta(days=20),
            end_date=date.today() + timedelta(days=21),
        )
        rows = recommend_directory_for_workspace(
            uuid4(), q="AI conferences in Europe", limit=20
        )
        names = [row["name"] for row in rows]
        self.assertIn(visible.name, names)
        self.assertNotIn("Secret AI Summit", names)

    @override_settings(
        CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
        DISCOVERY_WORKSPACE_DAILY_LIMIT=1,
        DISCOVERY_DAILY_COST_CAP_USD=10,
        DISCOVERY_ESTIMATED_COST_USD=0.1,
    )
    def test_job_uses_cache_and_rate_limit(self):
        from django.core.cache import cache

        cache.clear()
        workspace = Workspace.objects.create(name="Discover Jobs")
        store_discovery_cache(
            "fintech events Dubai",
            workspace.id,
            {"matched_ids": [], "provider": "cache"},
        )
        with patch("apps.events.tasks.run_discovery_search_job.delay") as delay:
            with self.captureOnCommitCallbacks(execute=True):
                job = create_discovery_job(
                    workspace_id=workspace.id,
                    user=None,
                    prompt="fintech events Dubai",
                    curated_count=1,
                    force=True,
                )
        delay.assert_called_once()
        self.assertEqual(job.status, DiscoveryJobStatus.QUEUED)
        result = execute_discovery_job(job.id)
        job.refresh_from_db()
        self.assertTrue(result["cache_hit"])
        self.assertEqual(job.status, DiscoveryJobStatus.DONE)
        self.assertTrue(job.cache_hit)
        self.assertTrue(discovery_cache_key("fintech events Dubai", workspace.id))

        DiscoveryJob.objects.create(
            workspace=workspace,
            prompt="already used",
            provider_called=True,
        )
        self.assertIn("daily AI search limit", limit_error(workspace.id))


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class DirectoryReviewApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="reviewer@example.com", password="pass12345")
        PlatformAdmin.objects.create(user=self.user, role=PlatformAdminRole.EDITOR)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.entry = EventDirectoryEntry.objects.create(
            slug=f"ai-{uuid4().hex[:6]}",
            name="Future of Work Mumbai",
            status="draft",
            source=DirectoryEntrySource.AI_DISCOVERY,
            review_status=DirectoryReviewStatus.PENDING,
            source_url="https://example.com/fow",
            event_url="https://example.com/fow",
            confidence=0.67,
            industry="hr-tech",
            location="Mumbai",
            start_date=date(2026, 11, 4),
            end_date=date(2026, 11, 6),
            payload={"verification": {"checks": {"name": True, "dates": True, "location": True}}},
        )

    def test_approve_can_publish_without_wiping_dates(self):
        response = self.client.post(
            f"/api/v1/platform/event-directory/review/{self.entry.id}/approve/",
            {"publish": True},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.review_status, DirectoryReviewStatus.APPROVED)
        self.assertEqual(self.entry.status, "published")
        self.assertEqual(self.entry.start_date, date(2026, 11, 4))
        self.assertEqual(self.entry.end_date, date(2026, 11, 6))
        self.assertEqual(self.entry.location, "Mumbai")

    def test_reject_requires_a_reason_and_bulk_reject(self):
        missing = self.client.post(
            f"/api/v1/platform/event-directory/review/{self.entry.id}/reject/",
            {},
            format="json",
        )
        self.assertEqual(missing.status_code, 400)
        other = EventDirectoryEntry.objects.create(
            slug=f"ai2-{uuid4().hex[:6]}",
            name="Agent Expo",
            status="draft",
            source=DirectoryEntrySource.EXTERNAL_AGENT,
            review_status=DirectoryReviewStatus.PENDING,
            start_date=date(2026, 12, 1),
        )
        listed = self.client.get("/api/v1/platform/event-directory/review/")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["count"], 2)
        bulk = self.client.post(
            "/api/v1/platform/event-directory/review/bulk/",
            {"action": "reject", "ids": [str(self.entry.id), str(other.id)], "reason": "Duplicate"},
            format="json",
        )
        self.assertEqual(bulk.status_code, 200)
        self.assertEqual(bulk.data["updated"], 2)
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.review_status, DirectoryReviewStatus.REJECTED)
        self.assertEqual(self.entry.rejection_reason, "Duplicate")
        self.assertEqual(self.entry.start_date, date(2026, 11, 4))
