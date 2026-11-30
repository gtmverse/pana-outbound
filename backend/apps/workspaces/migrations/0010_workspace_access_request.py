# Generated manually for domain access request flow

import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("workspaces", "0009_alter_workspaceicpconfig_company_size_range_and_more"),
    ]

    operations = [
        migrations.CreateModel(
            name="WorkspaceAccessRequest",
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
                ("requester_email", models.EmailField(db_index=True, max_length=254)),
                ("requester_name", models.CharField(blank=True, max_length=255)),
                (
                    "approve_token",
                    models.UUIDField(default=uuid.uuid4, editable=False, unique=True),
                ),
                (
                    "decline_token",
                    models.UUIDField(default=uuid.uuid4, editable=False, unique=True),
                ),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("pending", "Pending"),
                            ("approved", "Approved"),
                            ("declined", "Declined"),
                            ("expired", "Expired"),
                        ],
                        db_index=True,
                        default="pending",
                        max_length=20,
                    ),
                ),
                ("expires_at", models.DateTimeField(db_index=True)),
                ("processed_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "processed_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="processed_access_requests",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="access_requests",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "workspace_access_requests",
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="workspaceaccessrequest",
            index=models.Index(fields=["workspace", "status"], name="workspaces_w_workspa_idx"),
        ),
        migrations.AddIndex(
            model_name="workspaceaccessrequest",
            index=models.Index(
                fields=["requester_email", "created_at"], name="workspaces_w_request_idx"
            ),
        ),
    ]
