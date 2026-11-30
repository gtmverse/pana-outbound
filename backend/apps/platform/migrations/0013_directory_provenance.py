import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def _source_for_row(payload, source_item_id, status):
    payload = payload if isinstance(payload, dict) else {}
    marker = str(payload.get("source") or "")
    item = str(source_item_id or "")
    if item.startswith("discovered:") or marker == "discovered_event":
        return "ai_discovery"
    if marker == "owned_event" or item.startswith("owned:"):
        return "owned_event"
    if item and not item.startswith("discovered:") and marker not in ("discovered_event", "owned_event", "admin"):
        return "webflow"
    return "admin"


def _mark_published_approved(apps, schema_editor):
    Entry = apps.get_model("platform", "EventDirectoryEntry")
    for entry in Entry.objects.all().iterator():
        source = _source_for_row(entry.payload, entry.source_item_id, entry.status)
        review = entry.review_status or "approved"
        if source == "ai_discovery" and entry.status == "draft":
            review = "pending"
        elif entry.status == "published":
            review = "approved"
        Entry.objects.filter(pk=entry.pk).update(source=source, review_status=review)


def _noop(apps, schema_editor):
    return None


class Migration(migrations.Migration):
    dependencies = [
        ("platform", "0012_directory_location_and_search"),
        ("events", "0045_discoveryjob"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="source",
            field=models.CharField(
                blank=True,
                choices=[
                    ("webflow", "Webflow"),
                    ("admin", "Admin"),
                    ("bulk_sync", "Bulk sync"),
                    ("ai_discovery", "AI discovery"),
                    ("external_agent", "External agent"),
                    ("owned_event", "Owned event"),
                ],
                default="",
                max_length=32,
            ),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="source_url",
            field=models.URLField(blank=True, default="", max_length=1000),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="discovered_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="directory_entries_discovered",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="discovery_job",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="directory_entries",
                to="events.discoveryjob",
            ),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="confidence",
            field=models.FloatField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="verification_status",
            field=models.CharField(
                choices=[
                    ("unverified", "Unverified"),
                    ("verified", "Verified"),
                    ("failed", "Failed"),
                ],
                default="unverified",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="verified_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="review_status",
            field=models.CharField(
                choices=[
                    ("pending", "Pending"),
                    ("approved", "Approved"),
                    ("rejected", "Rejected"),
                ],
                db_index=True,
                default="approved",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="reviewed_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="directory_entries_reviewed",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="reviewed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="rejection_reason",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.RunPython(_mark_published_approved, _noop),
    ]
