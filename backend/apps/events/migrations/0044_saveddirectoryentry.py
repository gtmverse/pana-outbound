# Generated manually for SavedDirectoryEntry watchlist

import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0043_discoveredevent_status_dismissed"),
        ("platform", "0011_directory_entry_embeddings"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("workspaces", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="SavedDirectoryEntry",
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
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "directory_entry",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="saves",
                        to="platform.eventdirectoryentry",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="saved_directory_entries",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="saved_directory_entries",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "saved_directory_entries",
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddConstraint(
            model_name="saveddirectoryentry",
            constraint=models.UniqueConstraint(
                fields=("user", "directory_entry", "workspace"),
                name="unique_user_workspace_saved_directory",
            ),
        ),
    ]
