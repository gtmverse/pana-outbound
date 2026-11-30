# Generated manually for workspace public host custom domains

import uuid

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0014_workspace_subdomain_slug"),
    ]

    operations = [
        migrations.CreateModel(
            name="WorkspacePublicHost",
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
                ("hostname", models.CharField(max_length=253, unique=True)),
                (
                    "service_type",
                    models.CharField(
                        choices=[
                            ("share", "All public pages"),
                            ("forms", "Forms"),
                            ("events", "Events & landing pages"),
                            ("business_cards", "Business cards"),
                        ],
                        default="share",
                        max_length=32,
                    ),
                ),
                (
                    "is_primary",
                    models.BooleanField(
                        default=False,
                        help_text="Primary hostname used in share links for this service type.",
                    ),
                ),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("pending_dns", "Pending DNS"),
                            ("verifying", "Verifying"),
                            ("active", "Active"),
                            ("failed", "Failed"),
                            ("disabled", "Disabled"),
                        ],
                        default="pending_dns",
                        max_length=20,
                    ),
                ),
                (
                    "verification_token",
                    models.CharField(blank=True, default="", max_length=64),
                ),
                ("verified_at", models.DateTimeField(blank=True, null=True)),
                (
                    "provider",
                    models.CharField(default="vercel", max_length=32),
                ),
                (
                    "provider_domain_id",
                    models.CharField(blank=True, default="", max_length=128),
                ),
                ("last_error", models.TextField(blank=True, default="")),
                ("metadata", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="public_hosts",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "workspace_public_hosts",
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="workspacepublichost",
            index=models.Index(fields=["hostname"], name="workspace_p_hostnam_6a0f0d_idx"),
        ),
        migrations.AddIndex(
            model_name="workspacepublichost",
            index=models.Index(
                fields=["workspace", "service_type"],
                name="workspace_p_workspa_8d4b2a_idx",
            ),
        ),
        migrations.AddConstraint(
            model_name="workspacepublichost",
            constraint=models.UniqueConstraint(
                condition=models.Q(("is_primary", True)),
                fields=("workspace", "service_type"),
                name="unique_primary_public_host_per_service",
            ),
        ),
    ]
