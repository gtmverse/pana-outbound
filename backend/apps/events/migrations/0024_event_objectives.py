import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("events", "0023_event_goals"),
    ]

    operations = [
        migrations.CreateModel(
            name="EventObjective",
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
                    "slug",
                    models.CharField(
                        blank=True,
                        help_text="Stable key for system objectives (e.g. demand_generation).",
                        max_length=64,
                        null=True,
                    ),
                ),
                ("name", models.CharField(max_length=255)),
                ("description", models.TextField(blank=True)),
                ("color", models.CharField(default="#3B82F6", max_length=50)),
                ("icon", models.CharField(blank=True, max_length=100)),
                ("is_system_default", models.BooleanField(default=False)),
                ("is_active", models.BooleanField(default=True)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="created_event_objectives",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="event_objectives",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "event_objectives",
                "ordering": ["sort_order", "name"],
            },
        ),
        migrations.CreateModel(
            name="EventKeyResult",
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
                    "slug",
                    models.CharField(
                        blank=True,
                        help_text="Stable key for system key results.",
                        max_length=64,
                        null=True,
                    ),
                ),
                ("name", models.CharField(max_length=255)),
                ("is_system_default", models.BooleanField(default=False)),
                ("is_active", models.BooleanField(default=True)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "objective",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="key_results",
                        to="events.eventobjective",
                    ),
                ),
            ],
            options={
                "db_table": "event_key_results",
                "ordering": ["sort_order", "name"],
            },
        ),
        migrations.AddConstraint(
            model_name="eventobjective",
            constraint=models.UniqueConstraint(
                condition=models.Q(("slug__isnull", False), ("workspace__isnull", True)),
                fields=("slug",),
                name="unique_system_event_objective_slug",
            ),
        ),
        migrations.AddConstraint(
            model_name="eventobjective",
            constraint=models.UniqueConstraint(
                condition=models.Q(("workspace__isnull", False)),
                fields=("workspace", "name"),
                name="unique_workspace_event_objective_name",
            ),
        ),
        migrations.AddConstraint(
            model_name="eventkeyresult",
            constraint=models.UniqueConstraint(
                condition=models.Q(("slug__isnull", False)),
                fields=("objective", "slug"),
                name="unique_event_key_result_slug_per_objective",
            ),
        ),
    ]
