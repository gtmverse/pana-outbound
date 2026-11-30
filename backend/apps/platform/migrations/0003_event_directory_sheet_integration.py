# Generated manually

import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("platform", "0002_import_batch_status_file"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="EventDirectorySheetIntegration",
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
                ("spreadsheet_id", models.CharField(blank=True, default="", max_length=128)),
                ("sheet_tab_name", models.CharField(default="Events", max_length=128)),
                ("spreadsheet_url", models.URLField(blank=True, default="", max_length=1000)),
                ("oauth_tokens", models.TextField(blank=True, default="")),
                ("sync_enabled", models.BooleanField(default=False)),
                ("sync_interval_seconds", models.PositiveIntegerField(default=30)),
                ("last_synced_at", models.DateTimeField(blank=True, null=True)),
                ("last_error", models.TextField(blank=True, default="")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "connected_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="event_directory_sheet_integrations",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "event_directory_sheet_integrations",
            },
        ),
    ]
