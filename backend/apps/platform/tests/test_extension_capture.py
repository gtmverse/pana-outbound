"""Tests for Chrome extension site-scrape capture ingest."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.models.site_scrape import SiteScrapeEntity, SiteScrapeJob
from apps.platform.services.site_intelligence.extension_capture import (
    ingest_extension_capture,
)

User = get_user_model()


@override_settings(PLATFORM_ADMIN_PORTAL_ENABLED=True)
class ExtensionCaptureTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="ext@example.com",
            password="testpass123",
        )
        PlatformAdmin.objects.create(user=self.user, role=PlatformAdminRole.EDITOR)
        self.directory = EventDirectoryEntry.objects.create(
            slug="demo-conf-2026",
            name="Demo Conf 2026",
            status=EventDirectoryStatus.PUBLISHED,
            event_url="https://example.com/event",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch(
        "apps.platform.services.site_intelligence.extension_capture.extract_entities_from_text"
    )
    def test_ingest_creates_job_and_entities(self, mock_extract):
        mock_extract.return_value = [
            {
                "entity_type": "speaker",
                "name": "Ada Lovelace",
                "title": "CTO",
                "company": "Analytical Engines",
                "linkedin_url": "https://www.linkedin.com/in/ada",
                "confidence": 0.9,
                "extraction_method": "llm",
                "raw": {},
            },
            {
                "entity_type": "sponsor",
                "name": "Acme Corp",
                "website": "https://acme.example",
                "confidence": 0.8,
                "extraction_method": "llm",
                "raw": {},
            },
        ]
        result = ingest_extension_capture(
            page_url="https://example.com/event/speakers",
            html="<div><h2>Ada Lovelace</h2><p>CTO, Analytical Engines</p></div>",
            page_title="Speakers",
            entity_type_hint="speaker",
            directory_entry_id=self.directory.id,
            user=self.user,
        )
        self.assertEqual(result["entities_created"], 2)
        job = SiteScrapeJob.objects.get(id=result["job_id"])
        self.assertEqual(job.directory_entry_id, self.directory.id)
        self.assertEqual(job.options.get("source"), "chrome_extension")
        self.assertEqual(job.status, SiteScrapeJob.Status.COMPLETED)
        self.assertEqual(
            SiteScrapeEntity.objects.filter(job=job).count(),
            2,
        )

    @patch(
        "apps.platform.services.site_intelligence.extension_capture.extract_entities_from_text"
    )
    def test_api_from_extension(self, mock_extract):
        mock_extract.return_value = [
            {
                "entity_type": "sponsor",
                "name": "Globex",
                "confidence": 0.7,
                "extraction_method": "llm",
                "raw": {},
            }
        ]
        response = self.client.post(
            "/api/v1/platform/site-scrapes/from-extension/",
            {
                "page_url": "https://example.com/sponsors",
                "text": "Gold sponsors: Globex",
                "entity_type_hint": "sponsor",
                "directory_entry_id": str(self.directory.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.data["entities_created"], 1)
        self.assertIn("review_url", response.data)
        self.assertTrue(
            SiteScrapeEntity.objects.filter(name="Globex").exists()
        )

    def test_api_requires_platform_editor(self):
        outsider = User.objects.create_user(
            email="outsider@example.com",
            password="x",
        )
        self.client.force_authenticate(user=outsider)
        response = self.client.post(
            "/api/v1/platform/site-scrapes/from-extension/",
            {
                "page_url": "https://example.com/x",
                "text": "Someone",
            },
            format="json",
        )
        self.assertIn(response.status_code, (403, 401))
