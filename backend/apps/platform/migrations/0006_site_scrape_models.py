# Generated manually for platform site scrape jobs

import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("platform", "0005_sheet_integration_related_collections"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="SiteScrapeJob",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("seed_url", models.URLField(max_length=2000)),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("pending", "Pending"),
                            ("crawling", "Crawling"),
                            ("classifying", "Classifying"),
                            ("extracting", "Extracting"),
                            ("completed", "Completed"),
                            ("failed", "Failed"),
                        ],
                        db_index=True,
                        default="pending",
                        max_length=20,
                    ),
                ),
                (
                    "options",
                    models.JSONField(
                        blank=True,
                        default=dict,
                        help_text="max_pages, extract_speakers/sponsors/exhibitors, etc.",
                    ),
                ),
                ("stats", models.JSONField(blank=True, default=dict)),
                ("error_message", models.TextField(blank=True, default="")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("completed_at", models.DateTimeField(blank=True, null=True)),
                (
                    "started_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="site_scrape_jobs",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "platform_site_scrape_jobs",
                "ordering": ["-created_at"],
            },
        ),
        migrations.CreateModel(
            name="SiteScrapePage",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("url", models.URLField(max_length=2000)),
                (
                    "page_type",
                    models.CharField(
                        choices=[
                            ("home", "Home"),
                            ("speakers", "Speakers"),
                            ("sponsors", "Sponsors"),
                            ("exhibitors", "Exhibitors"),
                            ("agenda", "Agenda"),
                            ("other", "Other"),
                            ("unknown", "Unknown"),
                        ],
                        db_index=True,
                        default="unknown",
                        max_length=20,
                    ),
                ),
                ("http_status", models.PositiveSmallIntegerField(blank=True, null=True)),
                ("title", models.CharField(blank=True, default="", max_length=512)),
                ("raw_markdown", models.TextField(blank=True, default="")),
                ("classify_meta", models.JSONField(blank=True, default=dict)),
                ("fetched_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "job",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="pages",
                        to="platform.sitescrapejob",
                    ),
                ),
            ],
            options={
                "db_table": "platform_site_scrape_pages",
                "ordering": ["created_at"],
            },
        ),
        migrations.CreateModel(
            name="SiteScrapeEntity",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                (
                    "entity_type",
                    models.CharField(
                        choices=[
                            ("speaker", "Speaker"),
                            ("sponsor", "Sponsor"),
                            ("exhibitor", "Exhibitor"),
                        ],
                        db_index=True,
                        max_length=20,
                    ),
                ),
                ("name", models.CharField(max_length=512)),
                ("title", models.CharField(blank=True, default="", max_length=512)),
                ("company", models.CharField(blank=True, default="", max_length=512)),
                ("tier", models.CharField(blank=True, default="", max_length=128)),
                ("bio", models.TextField(blank=True, default="")),
                ("photo_url", models.URLField(blank=True, default="", max_length=2000)),
                ("website", models.URLField(blank=True, default="", max_length=2000)),
                (
                    "linkedin_url",
                    models.URLField(blank=True, default="", max_length=2000),
                ),
                (
                    "twitter_url",
                    models.URLField(blank=True, default="", max_length=2000),
                ),
                ("evidence_snippet", models.TextField(blank=True, default="")),
                ("confidence", models.FloatField(default=0.5)),
                (
                    "extraction_method",
                    models.CharField(blank=True, default="llm", max_length=64),
                ),
                (
                    "review_status",
                    models.CharField(
                        choices=[
                            ("pending", "Pending"),
                            ("confirmed", "Confirmed"),
                            ("rejected", "Rejected"),
                        ],
                        db_index=True,
                        default="pending",
                        max_length=20,
                    ),
                ),
                ("raw", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "job",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="entities",
                        to="platform.sitescrapejob",
                    ),
                ),
                (
                    "source_page",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="entities",
                        to="platform.sitescrapepage",
                    ),
                ),
            ],
            options={
                "db_table": "platform_site_scrape_entities",
                "ordering": ["entity_type", "name"],
            },
        ),
        migrations.AddIndex(
            model_name="sitescrapepage",
            index=models.Index(
                fields=["job", "page_type"],
                name="sitescrape_job_ptype_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="sitescrapeentity",
            index=models.Index(
                fields=["job", "entity_type", "review_status"],
                name="sitescrape_job_ent_rev_idx",
            ),
        ),
    ]
