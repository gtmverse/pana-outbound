"""Backfill start_datetime/end_datetime for events created before they were derived.

The columns have existed since 0001 but nothing ever wrote them, so every row is
NULL. Event.save() now derives them, which fixes rows as they are edited — this
fills in the ones nobody touches.

The combine logic is duplicated here rather than imported from
apps.events.services.event_datetime on purpose: a data migration has to keep
behaving the way it did the day it ran, and importing live code would let a later
change rewrite history.
"""

from datetime import datetime, time, timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db import migrations

BATCH_SIZE = 500

DEFAULT_START_TIME = time(0, 0)
DEFAULT_END_TIME = time(23, 59, 59)


def _tzinfo(name):
    if not name:
        return dt_timezone.utc
    try:
        return ZoneInfo(str(name).strip())
    except (ZoneInfoNotFoundError, ValueError):
        return dt_timezone.utc


def _combine(date_value, time_value, tzinfo, default_time):
    if not date_value:
        return None
    return datetime.combine(date_value, time_value or default_time).replace(
        tzinfo=tzinfo
    )


def backfill(apps, schema_editor):
    Event = apps.get_model("events", "Event")

    pending = []
    queryset = (
        Event.objects.filter(start_datetime__isnull=True, end_datetime__isnull=True)
        .exclude(start_date__isnull=True, end_date__isnull=True)
        .only("id", "start_date", "start_time", "end_date", "end_time", "timezone")
    )

    for event in queryset.iterator(chunk_size=BATCH_SIZE):
        tzinfo = _tzinfo(event.timezone)
        event.start_datetime = _combine(
            event.start_date, event.start_time, tzinfo, DEFAULT_START_TIME
        )
        event.end_datetime = _combine(
            event.end_date, event.end_time, tzinfo, DEFAULT_END_TIME
        )
        pending.append(event)
        if len(pending) >= BATCH_SIZE:
            Event.objects.bulk_update(pending, ["start_datetime", "end_datetime"])
            pending = []

    if pending:
        Event.objects.bulk_update(pending, ["start_datetime", "end_datetime"])


def unbackfill(apps, schema_editor):
    """Restore the pre-migration state so the migration can be rolled back."""
    Event = apps.get_model("events", "Event")
    Event.objects.update(start_datetime=None, end_datetime=None)


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0041_eventinvitation_unique_event_invitation_event_phone"),
    ]

    operations = [
        migrations.RunPython(backfill, unbackfill),
    ]
