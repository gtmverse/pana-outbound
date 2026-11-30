# Generated manually for social_cards app

import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("events", "0016_rename_event_activ_event_i_6f0b0d_idx_event_activ_event_i_66a5e1_idx"),
    ]

    operations = [
        migrations.CreateModel(
            name="EventSocialCard",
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
                ("template_id", models.CharField(max_length=64)),
                ("variant", models.CharField(default="dark", max_length=16)),
                ("content", models.JSONField(blank=True, default=dict)),
                ("branding", models.JSONField(blank=True, default=dict)),
                ("export_size", models.CharField(default="1080x1080", max_length=32)),
                ("prompt", models.TextField(blank=True)),
                ("ai_provider", models.CharField(blank=True, max_length=32)),
                ("ai_chat_history", models.JSONField(blank=True, default=list)),
                ("preview_image_url", models.URLField(blank=True, max_length=1000, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="social_cards_created",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "event",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="social_cards",
                        to="events.event",
                    ),
                ),
            ],
            options={
                "db_table": "event_social_cards",
                "ordering": ["-created_at"],
            },
        ),
    ]
