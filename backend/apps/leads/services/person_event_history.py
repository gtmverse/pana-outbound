"""Build cross-event attendance history for a person / email identity."""

from __future__ import annotations

from django.db.models import Q

from apps.leads.models import Lead
from apps.leads.models.activity import LeadActivity
from apps.leads.models.person import Person
from apps.leads.services.lead_dedup import lead_email_match_q, normalize_lead_email


def _lead_identity_filter(person: Person | None, email: str) -> Q:
    filters = Q()
    if person:
        filters |= Q(person_id=person.id)
    if email:
        filters |= lead_email_match_q(email)
    return filters


def _serialize_event_date(value) -> str | None:
    if not value:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _entry_from_lead(lead: Lead, *, current_lead_id: str | None) -> dict:
    event = lead.event
    return {
        "lead_id": str(lead.id),
        "event": (
            {
                "id": str(event.id),
                "name": event.name,
                "start_date": _serialize_event_date(event.start_date),
                "end_date": _serialize_event_date(event.end_date),
            }
            if event
            else None
        ),
        "event_name": lead.event_name or (event.name if event else ""),
        "event_date": (
            _serialize_event_date(lead.event_date)
            or _serialize_event_date(event.start_date if event else None)
        ),
        "captured_at": lead.captured_at.isoformat() if lead.captured_at else None,
        "status": lead.status,
        "is_current": bool(current_lead_id and str(lead.id) == str(current_lead_id)),
    }


def _entry_from_activity(
    activity: LeadActivity,
    *,
    lead: Lead,
    current_lead_id: str | None,
) -> dict | None:
    changes = activity.changes or {}
    event_id = changes.get("event_id")
    if not event_id:
        return None

    event_date = changes.get("event_date") or None
    captured_at = activity.created_at.isoformat() if activity.created_at else None
    return {
        "lead_id": str(lead.id),
        "event": {
            "id": str(event_id),
            "name": changes.get("event_name") or "",
            "start_date": event_date,
            "end_date": None,
        },
        "event_name": changes.get("event_name") or "",
        "event_date": event_date,
        "captured_at": captured_at,
        "status": lead.status,
        "is_current": bool(current_lead_id and str(lead.id) == str(current_lead_id)),
    }


def _entry_from_previous_event_activity(
    activity: LeadActivity,
    *,
    lead: Lead,
    current_lead_id: str | None,
) -> dict | None:
    changes = activity.changes or {}
    event_id = changes.get("previous_event_id")
    if not event_id:
        return None

    event_date = changes.get("previous_event_date") or None
    captured_at = activity.created_at.isoformat() if activity.created_at else None
    return {
        "lead_id": str(lead.id),
        "event": {
            "id": str(event_id),
            "name": changes.get("previous_event_name") or "",
            "start_date": event_date,
            "end_date": None,
        },
        "event_name": changes.get("previous_event_name") or "",
        "event_date": event_date,
        "captured_at": captured_at,
        "status": lead.status,
        "is_current": bool(current_lead_id and str(lead.id) == str(current_lead_id)),
    }


def _merge_history_entry(by_event: dict[str, dict], entry: dict | None) -> None:
    if not entry:
        return
    event_key = entry["event"]["id"]
    existing = by_event.get(event_key)
    if not existing:
        by_event[event_key] = entry
        return
    existing_time = existing.get("captured_at") or existing.get("event_date") or ""
    entry_time = entry.get("captured_at") or entry.get("event_date") or ""
    if entry_time > existing_time:
        by_event[event_key] = entry


def build_person_event_history_entries(
    workspace_id,
    person_id,
    *,
    current_lead_id: str | None = None,
) -> list[dict]:
    """
  Return distinct events attended by this person in the workspace.

  Sources:
  - Lead rows linked by person or email (legacy per-event leads)
  - LeadActivity rows that record event attendance on the canonical lead
    """
    person = Person.objects.filter(id=person_id).first()
    if not person:
        return []

    email = normalize_lead_email(person.primary_email)
    identity = _lead_identity_filter(person, email)
    if not identity:
        return []

    by_event: dict[str, dict] = {}

    lead_rows = (
        Lead.objects.filter(workspace_id=workspace_id)
        .filter(identity)
        .filter(event_id__isnull=False)
        .select_related("event")
        .order_by("-event_date", "-captured_at")
    )
    for lead in lead_rows:
        event_key = str(lead.event_id)
        if event_key not in by_event:
            by_event[event_key] = _entry_from_lead(lead, current_lead_id=current_lead_id)

    canonical_leads = Lead.objects.filter(workspace_id=workspace_id).filter(identity)
    activity_rows = (
        LeadActivity.objects.filter(
            lead__in=canonical_leads,
            action__in=[
                "event_attendance",
                "new_event_attendance",
                "returning_event_attendance",
                "lead_recaptured",
            ],
        )
        .select_related("lead", "lead__event")
        .order_by("created_at")
    )
    for activity in activity_rows:
        entry = _entry_from_activity(
            activity,
            lead=activity.lead,
            current_lead_id=current_lead_id,
        )
        _merge_history_entry(by_event, entry)
        if activity.action == "lead_recaptured":
            prior_entry = _entry_from_previous_event_activity(
                activity,
                lead=activity.lead,
                current_lead_id=current_lead_id,
            )
            _merge_history_entry(by_event, prior_entry)

    def sort_key(item: dict) -> str:
        return item.get("event_date") or item.get("captured_at") or ""

    return sorted(by_event.values(), key=sort_key)


def log_cross_event_capture(lead: Lead, event, *, user=None, source: str | None = None) -> None:
    """Record attendance at an additional event on the canonical lead."""
    from apps.leads.models.activity import LeadActivity

    event_id = str(getattr(event, "id", event))
    if LeadActivity.objects.filter(
        lead=lead,
        action__in=[
            "event_attendance",
            "new_event_attendance",
            "returning_event_attendance",
        ],
        changes__event_id=event_id,
    ).exists():
        return

    event_name = (getattr(event, "name", None) or lead.event_name or "Event").strip()
    event_date = _serialize_event_date(getattr(event, "start_date", None))

    LeadActivity.objects.create(
        lead=lead,
        user=user,
        action="event_attendance",
        details=f"Attended {event_name}",
        changes={
            "event_id": event_id,
            "event_name": event_name,
            "event_date": event_date or "",
            "source": source or lead.source or "",
        },
    )
