import uuid

from django.conf import settings
from django.db import migrations, models


def migrate_legacy_event_notes(apps, schema_editor):
    Event = apps.get_model("events", "Event")
    EventNote = apps.get_model("events", "EventNote")
    for event in Event.objects.exclude(notes="").exclude(notes__isnull=True).iterator():
        body = (event.notes or "").strip()
        if not body:
            continue
        if EventNote.objects.filter(event_id=event.id).exists():
            continue
        EventNote.objects.create(
            id=uuid.uuid4(),
            event_id=event.id,
            body=body,
            created_by_id=getattr(event, "owner_id", None),
        )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("events", "0033_event_notes"),
    ]

    operations = [
        migrations.CreateModel(
            name="EventNote",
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
                ("body", models.TextField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.SET_NULL,
                        related_name="event_notes_created",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "event",
                    models.ForeignKey(
                        on_delete=models.CASCADE,
                        related_name="event_notes",
                        to="events.event",
                    ),
                ),
            ],
            options={
                "db_table": "event_notes",
                "ordering": ["created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="eventnote",
            index=models.Index(
                fields=["event", "created_at"],
                name="event_notes_event_i_created_idx",
            ),
        ),
        migrations.RunPython(migrate_legacy_event_notes, noop_reverse),
    ]
