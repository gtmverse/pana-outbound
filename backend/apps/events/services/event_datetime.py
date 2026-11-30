"""Derive an event's combined start/end datetimes from its date + time + timezone.

`start_datetime` and `end_datetime` are what every schedule-aware consumer reads —
the WhatsApp pre-event reminder and post-event thank-you sweeps, campaign step
delays anchored to the event, the iCal export, and the calendar services' final
fallback — but nothing ever wrote them, so they were NULL on every row.

NULL does not fail loudly. The sweeps compare against them, and a NULL never
satisfies a comparison, so they matched zero events and reported a successful run
having dispatched nothing. `compute_step_send_time` falls back to counting from
the previous step, so "3 days before the event" silently became "3 days after the
last message". `get_localized_event_date` substitutes the string "TBD", so every
message that carried a date told the recipient the date was undecided.

Deriving them on save keeps them in step with the three fields an organiser
actually fills in, which is the only place the real answer has ever lived.
"""

from __future__ import annotations

from datetime import datetime, time, timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.core.exceptions import ValidationError

#: A missing start time means the event starts when its day does.
DEFAULT_START_TIME = time(0, 0)

#: A missing end time means the event runs until its day is over, not until it
#: begins. Anchoring the thank-you to midnight would send it before the event.
DEFAULT_END_TIME = time(23, 59, 59)

#: The fields the derived values are computed from.
SOURCE_FIELDS = ("start_date", "start_time", "end_date", "end_time", "timezone")

#: The fields this module owns.
DERIVED_FIELDS = ("start_datetime", "end_datetime")


def resolve_event_timezone(name):
    """The event's tzinfo, falling back to UTC rather than failing the save.

    `timezone` is a free-text CharField, so it can hold anything an importer or
    an older client put there. A bad value should cost the event its local
    offset, not its ability to be saved.
    """
    if not name:
        return dt_timezone.utc
    try:
        return ZoneInfo(str(name).strip())
    except (ZoneInfoNotFoundError, ValueError):
        return dt_timezone.utc


def combine_event_datetime(date_value, time_value, tzinfo, *, default_time):
    """One aware datetime from a date, an optional time, and a timezone."""
    if not date_value:
        return None
    naive = datetime.combine(date_value, time_value or default_time)
    return naive.replace(tzinfo=tzinfo)


def _field_value(event, field_name):
    """The field's Python value, even when a caller assigned a raw string.

    Django converts a DateField/TimeField assignment on the way to the database,
    not on the way onto the instance, so `Event.objects.create(start_date=
    "2026-03-12")` still holds a str when save() runs. Combining that raised
    TypeError and took the whole save down with it.

    An unparseable value resolves to None rather than raising: the field itself
    reports it properly a moment later, and a derived column is not the place to
    fail a save.
    """
    value = getattr(event, field_name, None)
    if value is None or value == "":
        return None
    try:
        return event._meta.get_field(field_name).to_python(value)
    except (ValidationError, TypeError, ValueError):
        return None


def derive_event_datetimes(event):
    """`(start_datetime, end_datetime)` for this event's current date fields."""
    tzinfo = resolve_event_timezone(getattr(event, "timezone", None))
    start = combine_event_datetime(
        _field_value(event, "start_date"),
        _field_value(event, "start_time"),
        tzinfo,
        default_time=DEFAULT_START_TIME,
    )
    end = combine_event_datetime(
        _field_value(event, "end_date"),
        _field_value(event, "end_time"),
        tzinfo,
        default_time=DEFAULT_END_TIME,
    )
    return start, end


def apply_event_datetimes(event) -> bool:
    """Write the derived values onto the instance. True when either changed.

    The derivation is authoritative: a caller that sets `start_datetime` directly
    has it overwritten from the date fields. That is the point — the two drifting
    apart is what left the combined fields empty in the first place.
    """
    start, end = derive_event_datetimes(event)
    changed = False
    if event.start_datetime != start:
        event.start_datetime = start
        changed = True
    if event.end_datetime != end:
        event.end_datetime = end
        changed = True
    return changed
