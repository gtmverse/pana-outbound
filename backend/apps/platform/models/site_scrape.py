"""Platform admin: event website crawl + AI entity extraction jobs."""

import uuid

from django.conf import settings
from django.db import models


class SiteScrapeJob(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        CRAWLING = "crawling", "Crawling"
        CLASSIFYING = "classifying", "Classifying"
        EXTRACTING = "extracting", "Extracting"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    seed_url = models.URLField(max_length=2000)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    options = models.JSONField(
        default=dict,
        blank=True,
        help_text="max_pages, extract_speakers/sponsors/exhibitors, etc.",
    )
    stats = models.JSONField(default=dict, blank=True)
    error_message = models.TextField(blank=True, default="")
    started_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="site_scrape_jobs",
    )
    directory_entry = models.ForeignKey(
        "platform.EventDirectoryEntry",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="site_scrape_jobs",
        help_text="Optional curated directory event this scrape enriches",
    )
    target_event = models.ForeignKey(
        "events.Event",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="site_scrape_jobs",
        help_text="Optional workspace event to publish confirmed entities into",
    )
    published_at = models.DateTimeField(null=True, blank=True)
    publish_stats = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "platform_site_scrape_jobs"
        ordering = ["-created_at"]

    def __str__(self):
        return f"SiteScrape {self.id} ({self.seed_url})"


class SiteScrapePage(models.Model):
    class PageType(models.TextChoices):
        HOME = "home", "Home"
        SPEAKERS = "speakers", "Speakers"
        SPONSORS = "sponsors", "Sponsors"
        EXHIBITORS = "exhibitors", "Exhibitors"
        ATTENDEES = "attendees", "Attendees"
        AGENDA = "agenda", "Agenda"
        OTHER = "other", "Other"
        UNKNOWN = "unknown", "Unknown"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    job = models.ForeignKey(
        SiteScrapeJob,
        on_delete=models.CASCADE,
        related_name="pages",
    )
    url = models.URLField(max_length=2000)
    page_type = models.CharField(
        max_length=20,
        choices=PageType.choices,
        default=PageType.UNKNOWN,
        db_index=True,
    )
    http_status = models.PositiveSmallIntegerField(null=True, blank=True)
    title = models.CharField(max_length=512, blank=True, default="")
    raw_markdown = models.TextField(blank=True, default="")
    language = models.CharField(
        max_length=16,
        blank=True,
        default="",
        db_index=True,
        help_text="ISO 639-1 detected page language",
    )
    classify_meta = models.JSONField(default=dict, blank=True)
    fetched_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "platform_site_scrape_pages"
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["job", "page_type"], name="sitescrape_job_ptype_idx"),
        ]

    def __str__(self):
        return f"{self.page_type}: {self.url}"


class SiteScrapeEntity(models.Model):
    class EntityType(models.TextChoices):
        SPEAKER = "speaker", "Speaker"
        SPONSOR = "sponsor", "Sponsor"
        EXHIBITOR = "exhibitor", "Exhibitor"
        ATTENDEE = "attendee", "Attendee"
        OTHER = "other", "Other"

    class ReviewStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        REJECTED = "rejected", "Rejected"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    job = models.ForeignKey(
        SiteScrapeJob,
        on_delete=models.CASCADE,
        related_name="entities",
    )
    source_page = models.ForeignKey(
        SiteScrapePage,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="entities",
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
    language = models.CharField(
        max_length=16,
        blank=True,
        default="",
        db_index=True,
        help_text="ISO 639-1 source language",
    )
    name_en = models.CharField(max_length=512, blank=True, default="")
    title_en = models.CharField(max_length=512, blank=True, default="")
    company_en = models.CharField(max_length=512, blank=True, default="")
    tier_en = models.CharField(max_length=128, blank=True, default="")
    bio_en = models.TextField(blank=True, default="")
    photo_url = models.URLField(max_length=2000, blank=True, default="")
    website = models.URLField(max_length=2000, blank=True, default="")
    linkedin_url = models.URLField(max_length=2000, blank=True, default="")
    twitter_url = models.URLField(max_length=2000, blank=True, default="")
    evidence_snippet = models.TextField(blank=True, default="")
    confidence = models.FloatField(default=0.5)
    extraction_method = models.CharField(max_length=64, blank=True, default="llm")
    review_status = models.CharField(
        max_length=20,
        choices=ReviewStatus.choices,
        default=ReviewStatus.PENDING,
        db_index=True,
    )
    raw = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "platform_site_scrape_entities"
        ordering = ["entity_type", "name"]
        indexes = [
            models.Index(
                fields=["job", "entity_type", "review_status"],
                name="sitescrape_job_ent_rev_idx",
            ),
        ]

    def __str__(self):
        return f"{self.entity_type}: {self.name}"
