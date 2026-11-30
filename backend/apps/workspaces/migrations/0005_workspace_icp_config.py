# Generated manually for WorkspaceICPConfig

import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0004_membership_ui_preferences"),
    ]

    operations = [
        migrations.CreateModel(
            name="WorkspaceICPConfig",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("primary_industry", models.CharField(blank=True, default="", max_length=255)),
                ("target_job_titles", models.JSONField(blank=True, default=list)),
                ("company_size_range", models.JSONField(blank=True, default=dict)),
                ("target_industry_verticals", models.JSONField(blank=True, default=list)),
                ("annual_event_budget", models.DecimalField(blank=True, decimal_places=2, max_digits=15, null=True)),
                ("per_event_budget_ceiling", models.DecimalField(blank=True, decimal_places=2, max_digits=15, null=True)),
                ("acceptable_booth_tiers", models.JSONField(blank=True, default=list)),
                ("lead_volume_target_year", models.PositiveIntegerField(blank=True, null=True)),
                ("demo_booking_target_year", models.PositiveIntegerField(blank=True, null=True)),
                ("expected_revenue_per_lead", models.DecimalField(blank=True, decimal_places=2, max_digits=15, null=True)),
                ("preferred_regions", models.JSONField(blank=True, default=list)),
                ("attend_global_flagships", models.BooleanField(default=False)),
                ("preferred_event_categories", models.JSONField(blank=True, default=list)),
                ("past_performance", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "workspace",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="icp_config",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "workspace_icp_configs",
            },
        ),
    ]
