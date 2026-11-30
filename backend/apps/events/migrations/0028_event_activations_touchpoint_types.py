# Generated manually for event activations + touchpoint types

import django.db.models.deletion
import uuid
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0027_event_lead_email_enabled"),
        ("workspaces", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="TouchpointType",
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
                ("name", models.CharField(max_length=100)),
                ("slug", models.SlugField(blank=True, max_length=100)),
                ("description", models.TextField(blank=True)),
                ("color", models.CharField(default="#6B7280", max_length=7)),
                ("sort_order", models.PositiveSmallIntegerField(default=100)),
                ("is_active", models.BooleanField(default=True)),
                (
                    "is_default",
                    models.BooleanField(
                        default=False,
                        help_text="True when seeded as a platform default",
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="touchpoint_types",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "touchpoint_types",
                "ordering": ["sort_order", "name"],
            },
        ),
        migrations.CreateModel(
            name="EventActivation",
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
                    "name",
                    models.CharField(
                        help_text="Display name, e.g. Main exhibition booth",
                        max_length=255,
                    ),
                ),
                ("description", models.TextField(blank=True)),
                ("location", models.CharField(blank=True, max_length=255)),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("planned", "Planned"),
                            ("live", "Live"),
                            ("done", "Done"),
                            ("cancelled", "Cancelled"),
                        ],
                        default="planned",
                        max_length=20,
                    ),
                ),
                (
                    "allocated_budget",
                    models.DecimalField(
                        blank=True,
                        decimal_places=2,
                        help_text="Optional envelope earmarked for this activation",
                        max_digits=15,
                        null=True,
                    ),
                ),
                (
                    "allocated_budget_currency",
                    models.CharField(
                        blank=True,
                        help_text="ISO currency for allocated_budget (defaults to event/workspace)",
                        max_length=3,
                        null=True,
                    ),
                ),
                ("sort_order", models.PositiveSmallIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "event",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="activations",
                        to="events.event",
                    ),
                ),
                (
                    "touchpoint_type",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="activations",
                        to="events.touchpointtype",
                    ),
                ),
            ],
            options={
                "db_table": "event_activations",
                "ordering": ["sort_order", "name"],
            },
        ),
        migrations.AddIndex(
            model_name="touchpointtype",
            index=models.Index(
                fields=["workspace", "is_active"],
                name="touchpoint__workspa_1a2b3c_idx",
            ),
        ),
        migrations.AddConstraint(
            model_name="touchpointtype",
            constraint=models.UniqueConstraint(
                fields=("workspace", "name"),
                name="unique_touchpoint_type_per_workspace",
            ),
        ),
        migrations.AddIndex(
            model_name="eventactivation",
            index=models.Index(
                fields=["event", "status"],
                name="event_activ_event_i_4d5e6f_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="eventactivation",
            index=models.Index(
                fields=["event", "touchpoint_type"],
                name="event_activ_event_i_7a8b9c_idx",
            ),
        ),
    ]
