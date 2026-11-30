"""Resolve which leads belong to an event under the one-lead multi-event model.

A lead may keep a single ``event_id`` (latest capture) while older attendances
are stored on LeadActivity (``event_attendance``, ``lead_recaptured``, etc.).
Event lead lists and audience stats must include both.
"""

from __future__ import annotations

from django.db.models import Q

from apps.leads.models import Lead
from apps.leads.models.activity import LeadActivity

# Activities that record "this person attended event X".
EVENT_ATTENDANCE_ACTIONS = (
    "event_attendance",
    "new_event_attendance",
    "returning_event_attendance",
    "lead_recaptured",
    "event_checkin",
)


def _event_id_str(event_id) -> str:
    return str(event_id)


def lead_ids_associated_with_event(workspace_id, event_id) -> list:
    """Return distinct lead IDs that belong to this event (FK or attendance history)."""
    eid = _event_id_str(event_id)
    direct_ids = Lead.objects.filter(
        workspace_id=workspace_id,
        event_id=event_id,
    ).values_list("id", flat=True)

    activity_ids = (
        LeadActivity.objects.filter(
            lead__workspace_id=workspace_id,
            action__in=EVENT_ATTENDANCE_ACTIONS,
        )
        .filter(Q(changes__event_id=eid) | Q(changes__previous_event_id=eid))
        .values_list("lead_id", flat=True)
    )

    return list({*direct_ids, *activity_ids})


def leads_associated_with_event_q(workspace_id, event_id) -> Q:
    """Q filter for leads associated with an event (current FK or history)."""
    eid = _event_id_str(event_id)
    activity_lead_ids = (
        LeadActivity.objects.filter(
            lead__workspace_id=workspace_id,
            action__in=EVENT_ATTENDANCE_ACTIONS,
        )
        .filter(Q(changes__event_id=eid) | Q(changes__previous_event_id=eid))
        .values("lead_id")
    )
    return Q(event_id=event_id) | Q(id__in=activity_lead_ids)


def person_has_prior_event_attendance(
    workspace_id,
    person_id,
    event_id,
    *,
    before=None,
) -> bool:
    """Whether this person attended a different event before ``before`` (or ever)."""
    if not person_id:
        return False
    eid = _event_id_str(event_id)

    prior_leads = Lead.objects.filter(
        workspace_id=workspace_id,
        person_id=person_id,
        event_id__isnull=False,
    ).exclude(event_id=event_id)
    if before is not None:
        prior_leads = prior_leads.filter(captured_at__lt=before)
    if prior_leads.exists():
        return True

    prior_acts = LeadActivity.objects.filter(
        lead__workspace_id=workspace_id,
        lead__person_id=person_id,
        action__in=EVENT_ATTENDANCE_ACTIONS,
    )
    if before is not None:
        prior_acts = prior_acts.filter(created_at__lt=before)

    for changes in prior_acts.values_list("changes", flat=True):
        if not isinstance(changes, dict):
            continue
        for key in ("event_id", "previous_event_id"):
            other = changes.get(key)
            if other and str(other) != eid:
                return True
    return False
