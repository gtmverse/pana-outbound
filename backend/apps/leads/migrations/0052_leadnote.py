import uuid

from django.conf import settings
from django.db import migrations, models
from django.utils import timezone


def migrate_legacy_lead_notes(apps, schema_editor):
    Lead = apps.get_model("leads", "Lead")
    LeadNote = apps.get_model("leads", "LeadNote")
    now = timezone.now()
    batch = []
    batch_size = 500

    qs = (
        Lead.objects.exclude(notes="")
        .exclude(notes__isnull=True)
        .only("id", "notes", "captured_by_id", "assigned_to_id")
        .iterator(chunk_size=batch_size)
    )
    for lead in qs:
        body = (lead.notes or "").strip()
        if not body:
            continue
        batch.append(
            LeadNote(
                id=uuid.uuid4(),
                lead_id=lead.id,
                body=body,
                created_by_id=getattr(lead, "captured_by_id", None)
                or getattr(lead, "assigned_to_id", None),
                created_at=now,
                updated_at=now,
            )
        )
        if len(batch) >= batch_size:
            LeadNote.objects.bulk_create(batch, batch_size=batch_size)
            batch.clear()

    if batch:
        LeadNote.objects.bulk_create(batch, batch_size=batch_size)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    # Avoid one giant transaction over thousands of note rows (pooler timeouts/locks).
    atomic = False

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("leads", "0051_merge_demobooking_mode_and_capture_fields"),
    ]

    operations = [
        migrations.CreateModel(
            name="LeadNote",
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
                        related_name="lead_notes_created",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "lead",
                    models.ForeignKey(
                        on_delete=models.CASCADE,
                        related_name="lead_notes",
                        to="leads.lead",
                    ),
                ),
            ],
            options={
                "db_table": "lead_notes",
                "ordering": ["created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="leadnote",
            index=models.Index(
                fields=["lead", "created_at"],
                name="lead_notes_lead_id_created_idx",
            ),
        ),
        migrations.RunPython(migrate_legacy_lead_notes, noop_reverse),
    ]
