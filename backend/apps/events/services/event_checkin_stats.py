"""Registered vs checked-in counts for hosted event attendance."""

from __future__ import annotations

from django.db.models import Q

from apps.leads.models import Lead
from apps.leads.services.attendee_pass import (
    REGISTRATION_EVENT_LEAD_SOURCES,
    REGISTRATION_LEAD_SOURCES,
)


def _registrant_q() -> Q:
    return Q(source__in=REGISTRATION_LEAD_SOURCES) | Q(
        event_lead_source__in=REGISTRATION_EVENT_LEAD_SOURCES
    )


def compute_event_checkin_stats(workspace_id, event_id) -> dict:
    """
    Attendance funnel for an event.

    registered_count — form registrants linked to the event
    checked_in_count — leads for this event with custom_fields_data.checked_in
    not_checked_in_count — registered but not yet checked in
    """
    base = Lead.objects.filter(workspace_id=workspace_id, event_id=event_id)
    registered_qs = base.filter(_registrant_q())
    registered_count = registered_qs.count()

    checked_in_qs = base.filter(custom_fields_data__checked_in=True)
    checked_in_count = checked_in_qs.count()

    registered_checked_in = registered_qs.filter(
        custom_fields_data__checked_in=True
    ).count()
    not_checked_in_count = max(registered_count - registered_checked_in, 0)

    checked_in_pct = (
        round((registered_checked_in / registered_count) * 100)
        if registered_count
        else 0
    )

    return {
        "registered_count": registered_count,
        "checked_in_count": checked_in_count,
        "registered_checked_in_count": registered_checked_in,
        "not_checked_in_count": not_checked_in_count,
        "checked_in_pct": checked_in_pct,
    }
