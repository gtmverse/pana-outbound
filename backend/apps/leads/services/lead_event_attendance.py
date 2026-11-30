"""Log and surface cross-event attendance in lead activity."""

from __future__ import annotations

from apps.leads.models import Lead
from apps.leads.services.lead_audience_stats import is_returning_attendee_at_event
from apps.leads.services.person_event_history import _serialize_event_date


def _event_display_name(lead: Lead) -> str:
    if lead.event_id and lead.event:
        return (lead.event.name or lead.event_name or "Event").strip()
    return (lead.event_name or "Event").strip()


def _prior_event_labels(lead: Lead) -> list[str]:
    if not lead.event_id:
        return []
    prior = (
        Lead.objects.filter(
            workspace_id=lead.workspace_id,
            person_id=lead.person_id,
            captured_at__lt=lead.captured_at,
            event_id__isnull=False,
        )
        .exclude(event_id=lead.event_id)
        .select_related("event")
        .order_by("-captured_at")
    )
    labels: list[str] = []
    seen: set = set()
    for row in prior:
        if row.event_id in seen:
            continue
        seen.add(row.event_id)
        name = (row.event.name if row.event else None) or row.event_name or "Event"
        labels.append(name.strip())
    return labels


def log_lead_event_attendance(lead: Lead, user=None) -> None:
    """Record new vs returning event attendance on the lead activity log."""
    if not lead.event_id:
        return

    from apps.leads.models.activity import LeadActivity

    event_id = str(lead.event_id)
    if LeadActivity.objects.filter(
        lead=lead,
        action__in=("new_event_attendance", "returning_event_attendance"),
        changes__event_id=event_id,
    ).exists():
        return

    event_name = _event_display_name(lead)
    if is_returning_attendee_at_event(lead):
        prior = _prior_event_labels(lead)
        prior_text = ", ".join(prior[:3])
        if len(prior) > 3:
            prior_text += f" (+{len(prior) - 3} more)"
        details = (
            f"Returning attendee at {event_name}"
            + (f" — previously at {prior_text}" if prior_text else "")
        )
        action = "returning_event_attendance"
    else:
        details = f"First event attendance — {event_name}"
        action = "new_event_attendance"

    LeadActivity.objects.create(
        lead=lead,
        user=user,
        action=action,
        details=details,
        changes={
            "event_id": str(lead.event_id),
            "event_name": event_name,
            "event_date": (
                _serialize_event_date(lead.event_date)
                or _serialize_event_date(
                    lead.event.start_date if lead.event and lead.event.start_date else None
                )
                or ""
            ),
        },
    )


def log_lead_checkin(lead: Lead, user=None) -> None:
    """Record event check-in on the lead activity log (once per event)."""
    if not lead.event_id:
        return

    from apps.leads.models.activity import LeadActivity

    event_id = str(lead.event_id)
    if LeadActivity.objects.filter(
        lead=lead,
        action="event_checkin",
        changes__event_id=event_id,
    ).exists():
        return

    event_name = _event_display_name(lead)
    LeadActivity.objects.create(
        lead=lead,
        user=user,
        action="event_checkin",
        details=f"Checked in at {event_name}",
        changes={
            "event_id": event_id,
            "event_name": event_name,
            "event_date": (
                _serialize_event_date(lead.event_date)
                or _serialize_event_date(
                    lead.event.start_date if lead.event and lead.event.start_date else None
                )
                or ""
            ),
        },
    )


def build_previous_event_attendance_activities(lead: Lead) -> list[dict]:
    """
    Synthetic activity rows from the person's other event leads in this workspace.
    Shown in the activity log for leads created before attendance logging existed.
    """
    if not lead.person_id:
        return []

    other_leads = (
        Lead.objects.filter(
            workspace_id=lead.workspace_id,
            person_id=lead.person_id,
            event_id__isnull=False,
        )
        .exclude(pk=lead.pk)
        .select_related("event")
        .order_by("-event_date", "-captured_at")
    )

    entries: list[dict] = []
    seen_events: set = set()
    for row in other_leads:
        if row.event_id in seen_events:
            continue
        seen_events.add(row.event_id)
        event_name = _event_display_name(row)
        captured = row.captured_at or row.created_at
        entries.append(
            {
                "id": f"history_{row.id}",
                "action": "previous_event_attendance",
                "created_at": captured.isoformat() if captured else None,
                "created_by": None,
                "created_by_email": None,
                "created_by_avatar_url": None,
                "details": f"Attended {event_name}",
                "changes": {},
            }
        )
    return entries
