import uuid

from django.conf import settings
from django.db import migrations, models


def migrate_legacy_demo_booking_notes(apps, schema_editor):
    DemoBooking = apps.get_model("leads", "DemoBooking")
    DemoBookingNote = apps.get_model("leads", "DemoBookingNote")
    batch = []
    for booking in (
        DemoBooking.objects.exclude(notes="")
        .exclude(notes__isnull=True)
        .iterator(chunk_size=500)
    ):
        body = (booking.notes or "").strip()
        if not body:
            continue
        batch.append(
            DemoBookingNote(
                id=uuid.uuid4(),
                booking_id=booking.id,
                body=body,
                mentioned_user_ids=[],
                created_by_id=getattr(booking, "created_by_id", None),
            )
        )
        if len(batch) >= 500:
            DemoBookingNote.objects.bulk_create(batch)
            batch = []
    if batch:
        DemoBookingNote.objects.bulk_create(batch)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("leads", "0053_leadnote_mentions"),
    ]

    operations = [
        migrations.CreateModel(
            name="DemoBookingNote",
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
                ("body", models.TextField(blank=True, default="")),
                (
                    "mentioned_user_ids",
                    models.JSONField(
                        blank=True,
                        default=list,
                        help_text="Workspace member user UUIDs mentioned in this note.",
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "booking",
                    models.ForeignKey(
                        on_delete=models.CASCADE,
                        related_name="booking_notes",
                        to="leads.demobooking",
                    ),
                ),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.SET_NULL,
                        related_name="demo_booking_notes_created",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "demo_booking_notes",
                "ordering": ["created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="demobookingnote",
            index=models.Index(
                fields=["booking", "created_at"],
                name="demo_bookin_booking_7f1a2c_idx",
            ),
        ),
        migrations.RunPython(migrate_legacy_demo_booking_notes, noop_reverse),
    ]
