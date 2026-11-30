"""Durable event intelligence entities promoted from platform site scrapes."""

import uuid

from django.db import models


class EventIntelligenceEntity(models.Model):
    class EntityType(models.TextChoices):
        SPEAKER = "speaker", "Speaker"
        SPONSOR = "sponsor", "Sponsor"
        EXHIBITOR = "exhibitor", "Exhibitor"
        ATTENDEE = "attendee", "Attendee"
        OTHER = "other", "Other"

    class EnrichmentStatus(models.TextChoices):
        NONE = "", "Not enriched"
        PENDING = "pending", "Pending"
        IN_PROGRESS = "in_progress", "In progress"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="intelligence_entities",
    )
    directory_entry = models.ForeignKey(
        "platform.EventDirectoryEntry",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="intelligence_entities",
    )
    source_scrape_job = models.ForeignKey(
        "platform.SiteScrapeJob",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="published_intelligence",
    )
    source_scrape_entity = models.ForeignKey(
        "platform.SiteScrapeEntity",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="published_copies",
    )
    entity_type = models.CharField(
        max_length=20,
        choices=EntityType.choices,
        db_index=True,
    )
    name = models.CharField(max_length=512)
    title = models.CharField(max_length=512, blank=True, default="")
    company = models.CharField(max_length=512, blank=True, default="")
    tier = models.CharField(max_length=128, blank=True, default="")
    bio = models.TextField(blank=True, default="")
    name_en = models.CharField(max_length=512, blank=True, default="")
    title_en = models.CharField(max_length=512, blank=True, default="")
    company_en = models.CharField(max_length=512, blank=True, default="")
    tier_en = models.CharField(max_length=128, blank=True, default="")
    bio_en = models.TextField(blank=True, default="")
    photo_url = models.URLField(max_length=2000, blank=True, default="")
    website = models.URLField(max_length=2000, blank=True, default="")
    linkedin_url = models.URLField(max_length=2000, blank=True, default="")
    twitter_url = models.URLField(max_length=2000, blank=True, default="")
    confidence = models.FloatField(default=0.5)
    enrichment_status = models.CharField(
        max_length=20,
        blank=True,
        default="",
        db_index=True,
    )
    enrichment_data = models.JSONField(default=dict, blank=True)
    raw = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_intelligence_entities"
        ordering = ["entity_type", "name"]
        indexes = [
            models.Index(
                fields=["event", "entity_type"],
                name="evt_intel_event_type_idx",
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["event", "source_scrape_entity"],
                condition=models.Q(source_scrape_entity__isnull=False),
                name="unique_event_scrape_entity_publish",
            ),
        ]

    def __str__(self):
        return f"{self.entity_type}: {self.name}"
