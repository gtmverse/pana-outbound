# Generated manually for DiscoveredEvent / SavedDiscoveredEvent

import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("events", "0004_event_team"),
        ("workspaces", "0005_workspace_icp_config"),
    ]

    operations = [
        migrations.CreateModel(
            name="DiscoveredEvent",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("dedupe_key", models.CharField(db_index=True, max_length=64)),
                ("payload", models.JSONField(blank=True, default=dict)),
                ("icp_fit_score", models.PositiveSmallIntegerField(blank=True, null=True)),
                ("region", models.CharField(blank=True, default="", max_length=64)),
                ("category_hint", models.CharField(blank=True, default="", max_length=255)),
                ("start_date", models.DateField(blank=True, null=True)),
                ("end_date", models.DateField(blank=True, null=True)),
                (
                    "status",
                    models.CharField(
                        choices=[("suggested", "Suggested"), ("converted", "Converted")],
                        default="suggested",
                        max_length=20,
                    ),
                ),
                ("fetched_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "converted_event",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="source_discovered_events",
                        to="events.event",
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="discovered_events",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "discovered_events",
                "ordering": ["-icp_fit_score", "-fetched_at"],
            },
        ),
        migrations.CreateModel(
            name="SavedDiscoveredEvent",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "discovered_event",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="saves",
                        to="events.discoveredevent",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="saved_discovered_events",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="saved_discovered_events",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "saved_discovered_events",
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddConstraint(
            model_name="discoveredevent",
            constraint=models.UniqueConstraint(fields=("workspace", "dedupe_key"), name="unique_discovered_event_per_workspace"),
        ),
        migrations.AddIndex(
            model_name="discoveredevent",
            index=models.Index(
                fields=["workspace", "start_date"],
                name="evdisc_ws_start_dt_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="discoveredevent",
            index=models.Index(
                fields=["workspace", "status"],
                name="evdisc_ws_status_idx",
            ),
        ),
        migrations.AddConstraint(
            model_name="saveddiscoveredevent",
            constraint=models.UniqueConstraint(fields=("user", "discovered_event"), name="unique_user_saved_discovered"),
        ),
    ]
