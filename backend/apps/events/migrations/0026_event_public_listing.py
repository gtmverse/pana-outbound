from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0025_seed_event_objectives"),
        ("platform", "0002_import_batch_status_file"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="public_listing_status",
            field=models.CharField(
                choices=[
                    ("private", "Private"),
                    ("pending_review", "Pending review"),
                    ("public", "Public"),
                ],
                db_index=True,
                default="private",
                help_text=(
                    "Owned events only: private (workspace-only), pending_review "
                    "(submitted to directory), public (approved for directory)."
                ),
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="event",
            name="directory_entry",
            field=models.ForeignKey(
                blank=True,
                help_text="Curated directory row synced from this owned event.",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="source_events",
                to="platform.eventdirectoryentry",
            ),
        ),
        migrations.AddField(
            model_name="event",
            name="public_listing_requested_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="event",
            name="public_listing_reviewed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="event",
            name="public_listing_reviewed_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="reviewed_public_event_listings",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
    ]
