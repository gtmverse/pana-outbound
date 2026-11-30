"""Shared helpers for creating demo bookings (standalone + nested on lead create)."""

from __future__ import annotations

import logging

from django.core.exceptions import ValidationError
from django.utils import timezone as django_timezone
from django.utils.dateparse import parse_datetime

from apps.leads.models import DemoBooking
from apps.leads.services.demo_booking_overlap import (
    find_overlapping_demo_booking,
    overlap_conflict_payload,
    should_check_demo_booking_overlap,
)
from common.permissions_service import require_permission_for_workspace

logger = logging.getLogger(__name__)


class DemoBookingCreateError(Exception):
    """Validation / conflict error with an API-ready payload."""

    def __init__(self, payload: dict, status_code: int = 400):
        self.payload = payload
        self.status_code = status_code
        super().__init__(payload.get("error") or payload.get("detail") or "demo_booking_error")


def parse_iso_datetime(value):
    """Parse ISO 8601 from the client (e.g. JS toISOString with Z) for DateTimeField."""
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value
    s = str(value).strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    dt = parse_datetime(s)
    if dt is None:
        return None
    if django_timezone.is_naive(dt):
        dt = django_timezone.make_aware(dt, django_timezone.utc)
    return dt


def fmt_dt(dt):
    return dt.isoformat() if dt else None


def pop_demo_booking_payload(data) -> dict | None:
    """
    Remove optional nested `demo_booking` from lead create body.
    Returns None when omitted; raises DemoBookingCreateError if present but not an object.
    """
    if data is None:
        return None
    raw = None
    if hasattr(data, "pop"):
        try:
            raw = data.pop("demo_booking", None)
        except TypeError:
            raw = data.get("demo_booking")
    elif isinstance(data, dict):
        raw = data.pop("demo_booking", None)
    if raw in (None, ""):
        return None
    if not isinstance(raw, dict):
        raise DemoBookingCreateError(
            {"error": "demo_booking must be an object.", "code": "invalid_demo_booking"},
            status_code=400,
        )
    return raw


def require_demo_create_permission(user, workspace) -> None:
    require_permission_for_workspace(user, workspace, "demo", "create")


def validate_demo_booking_schedule(
    workspace,
    payload: dict,
    *,
    exclude_booking_id=None,
) -> tuple:
    """
    Validate start/end (+ overlap). Returns (start_time, end_time, mode, source).
    """
    if payload.get("start_time") in (None, "") or payload.get("end_time") in (None, ""):
        raise DemoBookingCreateError(
            {"error": "demo_booking requires start_time and end_time."},
            status_code=400,
        )

    start_time = parse_iso_datetime(payload.get("start_time"))
    end_time = parse_iso_datetime(payload.get("end_time"))
    if start_time is None or end_time is None:
        raise DemoBookingCreateError(
            {"error": "Invalid start_time/end_time. Use ISO 8601 datetime."},
            status_code=400,
        )
    if end_time <= start_time:
        raise DemoBookingCreateError(
            {"error": "end_time must be after start_time."},
            status_code=400,
        )

    booking_mode = payload.get("mode") or "virtual"
    booking_source = payload.get("source") or "manual"
    if should_check_demo_booking_overlap(mode=booking_mode, source=booking_source):
        conflict = find_overlapping_demo_booking(
            workspace,
            start_time,
            end_time,
            exclude_booking_id=exclude_booking_id,
        )
        if conflict:
            raise DemoBookingCreateError(
                overlap_conflict_payload(conflict),
                status_code=409,
            )
    return start_time, end_time, booking_mode, booking_source


def _lead_display_name(lead) -> str:
    name = (getattr(lead, "display_name", None) or "").strip()
    if name:
        return name
    combined = f"{(lead.first_name or '').strip()} {(lead.last_name or '').strip()}".strip()
    if combined:
        return combined
    return (lead.email or "").strip() or "Lead"


def _payload_workspace_event_id(payload: dict):
    """Explicit Event FK from the client. Session title (event_name) is never used."""
    raw = payload.get("workspace_event_id")
    if raw in (None, ""):
        raw = payload.get("event_id")
    if raw in (None, ""):
        return None
    return raw


def resolve_workspace_event(*, workspace, payload: dict, lead=None):
    """
    Resolve the workspace Event to associate with a demo booking.

    Session title (`event_name`) and Event (`workspace_event`) are separate:
    never infer the Event from the session title. An explicit payload ID is
    validated against the workspace. If omitted, fall back to the linked lead's
    event when present.
    """
    from apps.events.models import Event

    raw_id = _payload_workspace_event_id(payload)
    if raw_id is not None:
        try:
            return Event.objects.get(pk=raw_id, workspace=workspace)
        except (Event.DoesNotExist, ValidationError, ValueError, TypeError) as exc:
            raise DemoBookingCreateError(
                {"error": "Event not found", "code": "event_not_found"},
                status_code=400,
            ) from exc

    if lead is not None and getattr(lead, "event_id", None):
        event = getattr(lead, "event", None)
        if event is not None and str(getattr(event, "workspace_id", "")) == str(workspace.id):
            return event
        return Event.objects.filter(pk=lead.event_id, workspace=workspace).first()
    return None


def serialize_demo_booking_summary(booking: DemoBooking) -> dict:
    return {
        "id": str(booking.id),
        "start_time": fmt_dt(booking.start_time),
        "end_time": fmt_dt(booking.end_time),
        "timezone": booking.timezone or "UTC",
        "status": booking.status,
        "mode": booking.mode or "",
        "source": booking.source or "",
        "meeting_link": booking.meeting_link or "",
        "notes": booking.notes or "",
        "rep_id": str(booking.rep_id) if booking.rep_id else None,
        "workspace_event_id": (
            str(booking.workspace_event_id) if booking.workspace_event_id else None
        ),
    }


def _link_booking_on_lead(*, lead, booking, preserve_lead_source: bool = True) -> None:
    """
    Attach booking to lead, preserve capture source, update latest-touch + lifecycle.

    preserve_lead_source is kept for callers; source is never overwritten when set.
    """
    from apps.leads.services.demo_booking_conversion import apply_demo_engagement_to_lead

    apply_demo_engagement_to_lead(lead, booking)


def _log_demo_created_activity(booking, user) -> None:
    from apps.leads.models.activity import LeadActivity

    lead = getattr(booking, "lead", None)
    if not lead:
        return
    title = (booking.event_name or "").strip() or "Demo session"
    try:
        LeadActivity.objects.create(
            lead=lead,
            user=user,
            action="demo_booking_created",
            details=f"Demo scheduled: {title}",
            changes={
                "booking_id": {"old": None, "new": str(booking.id)},
                "start_time": {"old": None, "new": fmt_dt(booking.start_time)},
                "end_time": {"old": None, "new": fmt_dt(booking.end_time)},
                "mode": {"old": None, "new": booking.mode or ""},
            },
        )
    except Exception:
        logger.exception(
            "Failed to log demo_booking_created activity for booking %s", booking.id
        )


def create_demo_booking_for_lead(
    *,
    workspace,
    lead,
    user,
    payload: dict,
    preserve_lead_source: bool = True,
    check_overlap: bool = True,
) -> DemoBooking:
    """
    Create a DemoBooking linked to an existing lead.

    When preserve_lead_source=True (default), do not overwrite Lead.source —
    link the booking, update latest-touch, and promote lifecycle to Demo Booked.
    """
    if check_overlap:
        start_time, end_time, booking_mode, booking_source = validate_demo_booking_schedule(
            workspace, payload
        )
    else:
        start_time = parse_iso_datetime(payload.get("start_time"))
        end_time = parse_iso_datetime(payload.get("end_time"))
        booking_mode = payload.get("mode") or "virtual"
        booking_source = payload.get("source") or "manual"

    person_id = getattr(lead, "person_id", None)
    rep_id = payload.get("rep_id") or None
    if rep_id == "":
        rep_id = None

    event_name = (payload.get("event_name") or "").strip()
    if not event_name and getattr(lead, "event_name", None):
        event_name = lead.event_name or ""

    workspace_event = resolve_workspace_event(
        workspace=workspace, payload=payload, lead=lead
    )

    create_kwargs = {
        "workspace": workspace,
        "lead": lead,
        "person_id": person_id,
        "lead_name": payload.get("lead_name") or _lead_display_name(lead),
        "lead_email": (payload.get("lead_email") or lead.email or "").strip().lower(),
        "company": payload.get("company") if payload.get("company") is not None else (lead.company or ""),
        "event_name": event_name,
        "workspace_event": workspace_event,
        "start_time": start_time,
        "end_time": end_time,
        "timezone": payload.get("timezone") or "UTC",
        "status": payload.get("status") or "scheduled",
        "source": booking_source,
        "mode": booking_mode,
        "notes": payload.get("notes") or "",
        "meeting_link": payload.get("meeting_link") or "",
        "calendar_event_id": payload.get("calendar_event_id") or "",
        "calendar_web_link": payload.get("calendar_web_link") or "",
        "calendar_provider": payload.get("calendar_provider") or "",
        "calendar_sync_status": payload.get("calendar_sync_status") or "",
        "created_by": user,
        "rep_id": rep_id,
    }
    if payload.get("calendar_last_synced_at"):
        create_kwargs["calendar_last_synced_at"] = parse_iso_datetime(
            payload.get("calendar_last_synced_at")
        )
    calendly_event_type_uri = payload.get("calendly_event_type_uri") or ""
    if calendly_event_type_uri:
        create_kwargs["calendly_event_type_uri"] = calendly_event_type_uri
    if payload.get("calendly_event_uri"):
        create_kwargs["calendly_event_uri"] = payload.get("calendly_event_uri")
    if payload.get("calendly_invitee_uri"):
        create_kwargs["calendly_invitee_uri"] = payload.get("calendly_invitee_uri")

    try:
        booking = DemoBooking.objects.create(**create_kwargs)
    except Exception as exc:
        msg = str(exc)
        if "calendly_event_type_uri" in msg and "does not exist" in msg:
            raise DemoBookingCreateError(
                {
                    "error": (
                        "Database migration required for Calendly demo fields. "
                        "Run: python manage.py migrate leads"
                    ),
                    "code": "migration_required",
                },
                status_code=500,
            ) from exc
        raise DemoBookingCreateError(
            {"error": f"Failed to create demo booking: {msg}"},
            status_code=500,
        ) from exc

    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=workspace.id,
            event_type="demo_booking.created",
            payload={
                "booking_id": str(booking.id),
                "lead_name": booking.lead_name or "",
                "actor_id": str(user.id),
                "target_url": f"/events/{workspace.id}/demo-bookings/{booking.id}",
            },
        )
    except Exception:
        logger.exception(
            "Failed to emit demo_booking.created for booking %s", booking.id
        )

    _link_booking_on_lead(
        lead=lead, booking=booking, preserve_lead_source=preserve_lead_source
    )
    _log_demo_created_activity(booking, user)

    try:
        from apps.integrations.services.hubspot_service import sync_demo_booking_to_hubspot

        sync_demo_booking_to_hubspot(workspace, booking)
    except Exception:
        logger.exception(
            "HubSpot demo meeting sync failed after create for booking %s", booking.id
        )

    return booking
