"""Tests for site-scrape → event intelligence publish / import."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.events.models.intelligence import EventIntelligenceEntity
from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.site_scrape import SiteScrapeEntity, SiteScrapeJob
from apps.platform.services.site_intelligence.publish import (
    DIRECTORY_INTEL_KEY,
    import_directory_intelligence_to_event,
    publish_confirmed_site_scrape,
)
from apps.pre_event_signals.models import PreEventSignalConfig
from apps.workspaces.models import Workspace

User = get_user_model()


class SiteScrapePublishTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="intel@example.com",
            password="x",
        )
        self.workspace = Workspace.objects.create(name="Intel WS")
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Advancing AI",
            owner=self.user,
        )
        self.directory = EventDirectoryEntry.objects.create(
            slug="advancing-ai-2026",
            name="Advancing AI 2026",
            status=EventDirectoryStatus.PUBLISHED,
            event_url="https://www.amd.com/en/corporate/events/advancing-ai.html",
        )
        self.job = SiteScrapeJob.objects.create(
            seed_url="https://www.amd.com/en/corporate/events/advancing-ai.html",
            status=SiteScrapeJob.Status.COMPLETED,
            started_by=self.user,
        )
        self.speaker = SiteScrapeEntity.objects.create(
            job=self.job,
            entity_type=SiteScrapeEntity.EntityType.SPEAKER,
            name="Jane Doe",
            company="AMD",
            linkedin_url="https://www.linkedin.com/in/janedoe",
            review_status=SiteScrapeEntity.ReviewStatus.CONFIRMED,
        )
        self.sponsor = SiteScrapeEntity.objects.create(
            job=self.job,
            entity_type=SiteScrapeEntity.EntityType.SPONSOR,
            name="Acme Cloud",
            website="https://acme.example",
            review_status=SiteScrapeEntity.ReviewStatus.CONFIRMED,
        )
        SiteScrapeEntity.objects.create(
            job=self.job,
            entity_type=SiteScrapeEntity.EntityType.SPEAKER,
            name="Rejected Person",
            review_status=SiteScrapeEntity.ReviewStatus.REJECTED,
        )

    def test_publish_to_event_creates_intelligence_and_seeds_handles(self):
        result = publish_confirmed_site_scrape(
            self.job,
            event=self.event,
            directory_entry=self.directory,
            seed_signal_handles=True,
        )
        self.assertEqual(result["entity_count"], 2)
        self.assertEqual(result["created"], 2)
        self.assertEqual(result["handles_added"], 1)

        entities = EventIntelligenceEntity.objects.filter(event=self.event)
        self.assertEqual(entities.count(), 2)
        self.assertTrue(
            entities.filter(entity_type="speaker", name="Jane Doe").exists()
        )
        self.assertTrue(
            entities.filter(entity_type="sponsor", name="Acme Cloud").exists()
        )

        config = PreEventSignalConfig.objects.get(event=self.event)
        handles = config.speaker_handles or []
        self.assertEqual(len(handles), 1)
        self.assertEqual(handles[0]["platform"], "linkedin")
        self.assertIn("janedoe", handles[0]["handle"])

        self.directory.refresh_from_db()
        pack = (self.directory.payload or {}).get(DIRECTORY_INTEL_KEY) or {}
        self.assertEqual(pack.get("entity_count"), 2)
        self.assertEqual(len(pack.get("entities") or []), 2)

        self.job.refresh_from_db()
        self.assertIsNotNone(self.job.published_at)
        self.assertEqual(self.job.target_event_id, self.event.id)

    def test_publish_is_idempotent(self):
        publish_confirmed_site_scrape(
            self.job, event=self.event, directory_entry=self.directory
        )
        result = publish_confirmed_site_scrape(
            self.job, event=self.event, directory_entry=self.directory
        )
        self.assertEqual(result["created"], 0)
        self.assertEqual(result["updated"], 2)
        self.assertEqual(
            EventIntelligenceEntity.objects.filter(event=self.event).count(), 2
        )
        # Handles already present — no new adds
        self.assertEqual(result["handles_added"], 0)

    def test_import_from_directory_pack(self):
        publish_confirmed_site_scrape(
            self.job,
            directory_entry=self.directory,
            seed_signal_handles=False,
        )
        # Link via custom_fields (sponsored create path)
        self.event.custom_fields_data = {
            **(self.event.custom_fields_data or {}),
            "directory_entry_id": str(self.directory.id),
        }
        self.event.save(update_fields=["custom_fields_data"])

        other_event = Event.objects.create(
            workspace=self.workspace,
            name="Copy event",
            owner=self.user,
            custom_fields_data={"directory_entry_id": str(self.directory.id)},
        )
        result = import_directory_intelligence_to_event(other_event)
        self.assertEqual(result["entity_count"], 2)
        self.assertEqual(
            EventIntelligenceEntity.objects.filter(event=other_event).count(), 2
        )
        config = PreEventSignalConfig.objects.get(event=other_event)
        self.assertEqual(len(config.speaker_handles or []), 1)

    def test_publish_requires_target(self):
        with self.assertRaises(ValueError):
            publish_confirmed_site_scrape(self.job)
