"""
Per-event lead audience stats: distinct attendees classified as new vs returning.

Under the one-lead multi-event model, attendance may live on Lead.event_id
(current snapshot) and/or LeadActivity history. Returning = the person attended
a different event in this workspace before their first attendance at the current
event. Counts distinct person_id (not lead rows).

Hot paths (dashboard bootstrap / reports) load workspace attendance in a few
queries and classify in memory — never per-lead / per-event DB round-trips.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from django.db.models import Q

from apps.leads.models import Lead
from apps.leads.models.activity import LeadActivity
from apps.leads.services.lead_event_scope import (
    EVENT_ATTENDANCE_ACTIONS,
    person_has_prior_event_attendance,
)
from apps.leads.services.lead_list_queryset import exclude_crm_imported_leads


@dataclass(frozen=True)
class _AttendanceIndex:
    """Bulk attendance data for one workspace."""

    # (person_id, event_id_str) -> earliest attendance time at that event
    first_at: dict
    # person_id -> [(event_id_str, at_time), ...] derived from first_at
    by_person: dict


def _stats_payload(total: int, returning: int) -> dict:
    new = total - returning
    new_pct = round((new / total) * 100) if total else 0
    returning_pct = round((returning / total) * 100) if total else 0
    return {
        "total_attendees": total,
        "new_attendees": new,
        "returning_attendees": returning,
        "new_pct": new_pct,
        "returning_pct": returning_pct,
    }


def _has_prior_from_index(index: _AttendanceIndex, person_id, event_id, before) -> bool:
    """True if this person attended a different event before ``before``."""
    if not person_id or before is None:
        return False
    eid = str(event_id)
    for other_eid, at_time in index.by_person.get(person_id, ()):
        if other_eid != eid and at_time is not None and at_time < before:
            return True
    return False


def _load_workspace_attendance_index(
    workspace_id, *, include_crm: bool = False
) -> _AttendanceIndex:
    """
    Load all non-CRM attendance for a workspace in two queries.

    ``include_crm`` keeps CRM-imported leads so per-event counts match the
    event's lead list (which shows them).

    Builds first_at: person+event first attendance. When an attendance activity
    exists for a lead+event, that activity time is used; otherwise lead.captured_at.
    Returning checks compare these first-attendance timestamps across events.
    """
    leads_qs = Lead.objects.filter(workspace_id=workspace_id, person_id__isnull=False)
    if not include_crm:
        leads_qs = exclude_crm_imported_leads(leads_qs)
    lead_rows = list(
        leads_qs.values("id", "person_id", "captured_at", "event_id")
    )
    if not lead_rows:
        return _AttendanceIndex(first_at={}, by_person={})

    lead_by_id = {row["id"]: row for row in lead_rows}
    # Subquery keeps the activity filter in SQL (avoids huge Python IN lists).
    non_crm_lead_pks = leads_qs.values("pk")

    activities = list(
        LeadActivity.objects.filter(
            lead_id__in=non_crm_lead_pks,
            action__in=EVENT_ATTENDANCE_ACTIONS,
        ).values("lead_id", "created_at", "changes")
    )

    # (lead_id, event_id_str) -> earliest matching activity created_at
    act_first: dict = {}
    # lead_id -> set of event_id_str from activities
    act_events_by_lead: dict = defaultdict(set)

    for act in activities:
        lead_id = act["lead_id"]
        lead = lead_by_id.get(lead_id)
        if not lead:
            continue
        created_at = act["created_at"]
        captured_at = lead["captured_at"]
        changes = act["changes"] if isinstance(act["changes"], dict) else {}
        for key in ("event_id", "previous_event_id"):
            raw = changes.get(key)
            if not raw:
                continue
            eid = str(raw)
            # Cross-event recapture logs prior attendance at "now". Prefer the
            # lead's captured_at when earlier so historical windows stay correct.
            if (
                key == "previous_event_id"
                and created_at is not None
                and captured_at is not None
                and captured_at < created_at
            ):
                at_time = captured_at
            else:
                at_time = created_at
            act_key = (lead_id, eid)
            prev = act_first.get(act_key)
            if prev is None or (at_time is not None and at_time < prev):
                act_first[act_key] = at_time
            act_events_by_lead[lead_id].add(eid)

    first_at: dict = {}

    for row in lead_rows:
        lead_id = row["id"]
        person_id = row["person_id"]
        captured_at = row["captured_at"]
        associated = set(act_events_by_lead.get(lead_id, ()))
        if row["event_id"]:
            associated.add(str(row["event_id"]))

        for eid in associated:
            act_time = act_first.get((lead_id, eid))
            at_time = act_time if act_time is not None else captured_at
            if at_time is None:
                continue
            key = (person_id, eid)
            existing = first_at.get(key)
            if existing is None or at_time < existing:
                first_at[key] = at_time

    by_person: dict = defaultdict(list)
    for (person_id, eid), at_time in first_at.items():
        by_person[person_id].append((eid, at_time))

    return _AttendanceIndex(first_at=first_at, by_person=dict(by_person))

def _persons_at_event(index: _AttendanceIndex, event_id) -> dict:
    """person_id -> first attendance time at this event."""
    eid = str(event_id)
    return {
        person_id: at_time
        for (person_id, event_key), at_time in index.first_at.items()
        if event_key == eid
    }


def compute_lead_audience_stats(workspace_id, event_id) -> dict:
    """
    Return audience breakdown for leads captured at an event.

    Keys: total_attendees, new_attendees, returning_attendees, new_pct,
    returning_pct, lead_count, duplicate_leads. ``total_attendees`` counts
    distinct people; extra lead rows for the same person are duplicates.
    """
    from apps.leads.services.lead_event_scope import lead_ids_associated_with_event

    index = _load_workspace_attendance_index(workspace_id, include_crm=True)
    persons = _persons_at_event(index, event_id)
    returning = sum(
        1
        for person_id, at_time in persons.items()
        if _has_prior_from_index(index, person_id, event_id, at_time)
    )
    payload = _stats_payload(len(persons), returning)
    lead_count = len(lead_ids_associated_with_event(workspace_id, event_id))
    payload["lead_count"] = lead_count
    payload["duplicate_leads"] = max(lead_count - len(persons), 0)
    return payload


def compute_all_events_audience_stats(workspace_id, start_dt, end_dt) -> dict:
    """
    Distinct attendees across all events with attendance in ``[start_dt, end_dt)``.

    A person is returning if they were returning at any event they attended
    during the window. Uses activity history (same rules as per-event stats),
    not only the lead row's current ``event_id``.
    """
    index = _load_workspace_attendance_index(workspace_id)

    # person_id -> returning at any in-period event attendance
    persons_in_period: dict = {}

    for (person_id, event_id), at_time in index.first_at.items():
        if at_time is None or at_time < start_dt or at_time >= end_dt:
            continue
        is_returning = _has_prior_from_index(index, person_id, event_id, at_time)
        existing = persons_in_period.get(person_id)
        if existing is None:
            persons_in_period[person_id] = is_returning
        elif is_returning:
            persons_in_period[person_id] = True

    returning = sum(1 for is_returning in persons_in_period.values() if is_returning)
    return _stats_payload(len(persons_in_period), returning)


def _first_attendance_time_at_event(lead: Lead, event_id) -> object | None:
    """Earliest activity / capture time that ties this lead to the event."""
    eid = str(event_id)
    activity = (
        LeadActivity.objects.filter(
            lead=lead,
            action__in=EVENT_ATTENDANCE_ACTIONS,
        )
        .filter(Q(changes__event_id=eid) | Q(changes__previous_event_id=eid))
        .order_by("created_at")
        .first()
    )
    if activity and activity.created_at:
        return activity.created_at
    if lead.event_id and str(lead.event_id) == eid:
        return lead.captured_at
    return lead.captured_at


def _person_first_attendance_map(workspace_id, event_id) -> dict:
    """
    Map person_id -> earliest attendance timestamp at this event.

    One entry per person among leads associated with the event.
    """
    index = _load_workspace_attendance_index(workspace_id)
    return _persons_at_event(index, event_id)


def get_audience_person_ids(workspace_id, event_id, attendee_type: str):
    """Return person IDs for new or returning attendees at an event."""
    if attendee_type not in ("new", "returning"):
        return []
    index = _load_workspace_attendance_index(workspace_id)
    persons = _persons_at_event(index, event_id)
    out = []
    for person_id, at_time in persons.items():
        is_returning = _has_prior_from_index(index, person_id, event_id, at_time)
        if attendee_type == "returning" and is_returning:
            out.append(person_id)
        elif attendee_type == "new" and not is_returning:
            out.append(person_id)
    return out


def apply_attendee_type_filter(queryset, workspace_id, event_id, attendee_type: str):
    """Filter lead rows to new/returning attendees at an event."""
    if not attendee_type or attendee_type == "all":
        return queryset
    if not event_id or event_id == "all":
        return queryset
    person_ids = get_audience_person_ids(workspace_id, event_id, attendee_type)
    if not person_ids:
        return queryset.none()
    return queryset.filter(person_id__in=person_ids)


def is_returning_attendee_at_event(lead) -> bool:
    """Whether this lead's person attended a prior event before this capture."""
    if not lead.person_id:
        return False
    event_id = lead.event_id
    if not event_id:
        return False
    at_time = _first_attendance_time_at_event(lead, event_id) or lead.captured_at
    return person_has_prior_event_attendance(
        lead.workspace_id,
        lead.person_id,
        event_id,
        before=at_time,
    )
