"""Create attendee records for people who already registered for owned events.

Registrants are leads on an owned event that came from a registration form or a
WhatsApp RSVP. Checked-in leads become checked-in attendees.
"""

import secrets

from django.db import migrations
from django.utils import timezone

REGISTRATION_SOURCES = {"form"}
REGISTRATION_EVENT_SOURCES = {"registration_form", "whatsapp_rsvp"}


def _ticket_code(used):
    while True:
        code = secrets.token_urlsafe(12).replace("-", "").replace("_", "")[:16].upper()
        if code not in used:
            used.add(code)
            return code


def backfill(apps, schema_editor):
    Event = apps.get_model("events", "Event")
    Lead = apps.get_model("leads", "Lead")
    EventParticipant = apps.get_model("events", "EventParticipant")

    used_codes = set(EventParticipant.objects.values_list("ticket_code", flat=True))
    owned_ids = [
        event_id
        for event_id, custom in Event.objects.values_list("id", "custom_fields_data")
        if isinstance(custom, dict) and custom.get("event_participation") == "owned"
    ]
    if not owned_ids:
        return

    existing = set(
        EventParticipant.objects.filter(event_id__in=owned_ids, lead__isnull=False)
        .values_list("event_id", "lead_id")
    )
    batch = []
    leads = Lead.objects.filter(event_id__in=owned_ids).only(
        "id", "event_id", "workspace_id", "source", "event_lead_source",
        "first_name", "last_name", "email", "phone", "company", "job_title",
        "custom_fields_data", "captured_at",
    )
    for lead in leads.iterator():
        source = (lead.source or "").strip().lower()
        event_source = (lead.event_lead_source or "").strip().lower()
        if source not in REGISTRATION_SOURCES and event_source not in REGISTRATION_EVENT_SOURCES:
            continue
        if (lead.event_id, lead.id) in existing:
            continue
        checked_in = bool((lead.custom_fields_data or {}).get("checked_in"))
        batch.append(
            EventParticipant(
                event_id=lead.event_id,
                workspace_id=lead.workspace_id,
                lead_id=lead.id,
                first_name=(lead.first_name or "")[:150],
                last_name=(lead.last_name or "")[:150],
                email=(lead.email or "").strip().lower(),
                phone=(lead.phone or "")[:50],
                company=(lead.company or "")[:150],
                job_title=(lead.job_title or "")[:150],
                role="attendee",
                status="checked_in" if checked_in else "registered",
                source="whatsapp" if event_source == "whatsapp_rsvp" else "form",
                ticket_code=_ticket_code(used_codes),
                registered_at=lead.captured_at or timezone.now(),
                checked_in_at=timezone.now() if checked_in else None,
            )
        )
        if len(batch) >= 500:
            EventParticipant.objects.bulk_create(batch)
            batch = []
    if batch:
        EventParticipant.objects.bulk_create(batch)


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0050_owned_event_hosting"),
        ("leads", "0065_lead_source_nearby_icp"),
    ]

    operations = [
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]
