"""
Sync demo booking updates/deletes to Google Calendar, Calendly, and HubSpot.

All operations are best-effort: local DB changes succeed even if external APIs fail.
"""

from __future__ import annotations

import logging
from datetime import timezone as dt_timezone

from django.utils import timezone

from apps.integrations.services.calendar_service import CalendarService
from apps.integrations.services.calendly_booking_service import (
    cancel_calendly_scheduled_event,
    create_calendly_invitee_booking,
    resolve_calendly_for_booking,
)
from apps.integrations.services.hubspot_service import (
    cancel_demo_booking_in_hubspot,
    sync_demo_booking_to_hubspot,
)

logger = logging.getLogger(__name__)


def _integration_user_for_booking(booking, fallback_user):
    if getattr(booking, "rep_id", None) and booking.rep:
        return booking.rep
    if getattr(booking, "created_by_id", None) and booking.created_by:
        return booking.created_by
    return fallback_user


def _is_google_meet_booking(booking) -> bool:
    mode = (booking.mode or "").strip().lower()
    source = (booking.source or "").strip().lower()
    if mode in ("google_meet", "virtual"):
        return bool((booking.calendar_event_id or "").strip())
    if source == "manual" and (booking.calendar_event_id or "").strip():
        return True
    return mode == "google_meet" and bool((booking.calendar_event_id or "").strip())


def _is_calendly_booking(booking) -> bool:
    source = (booking.source or "").strip().lower()
    mode = (booking.mode or "").strip().lower()
    if source == "calendly" or mode == "calendly":
        return bool((booking.calendly_event_uri or "").strip())
    return False


def _booking_cancelled(booking) -> bool:
    return (booking.status or "").strip().lower() == "cancelled"


def _sync_google_on_update(booking, user, *, time_changed: bool, title_changed: bool) -> str | None:
    if not _is_google_meet_booking(booking):
        return None
    if _booking_cancelled(booking):
        return _sync_google_delete(booking, user)

    if not time_changed and not title_changed:
        return None

    calendar_user = _integration_user_for_booking(booking, user)
    oauth_token = CalendarService.get_workspace_google_token(booking.workspace, calendar_user)
    if not oauth_token:
        return "Google Calendar is not connected for the assigned user"

    try:
        access_token = CalendarService.ensure_valid_token(oauth_token)
        title = (booking.event_name or "").strip() or f"Demo with {(booking.lead_name or 'lead').strip()}"
        result = CalendarService.update_demo_event_with_meet(
            access_token=access_token,
            calendar_event_id=booking.calendar_event_id,
            title=title,
            start_dt=booking.start_time,
            end_dt=booking.end_time,
            attendee_email=booking.lead_email,
            description=booking.notes or "",
            timezone_name=booking.timezone or "UTC",
        )
        meet_link = (result.get("meeting_link") or "").strip()
        if meet_link and meet_link != (booking.meeting_link or "").strip():
            booking.meeting_link = meet_link
            booking.save(update_fields=["meeting_link", "updated_at"])
        return None
    except Exception as exc:
        logger.warning("Google Calendar demo update failed for %s: %s", booking.id, exc)
        return str(exc)


def _sync_google_delete(booking, user) -> str | None:
    event_id = (booking.calendar_event_id or "").strip()
    if not event_id:
        return None

    calendar_user = _integration_user_for_booking(booking, user)
    oauth_token = CalendarService.get_workspace_google_token(booking.workspace, calendar_user)
    if not oauth_token:
        return "Google Calendar is not connected for the assigned user"

    try:
        access_token = CalendarService.ensure_valid_token(oauth_token)
        CalendarService.delete_calendar_event(access_token, event_id)
        return None
    except Exception as exc:
        logger.warning("Google Calendar demo delete failed for %s: %s", booking.id, exc)
        return str(exc)


def _sync_calendly_on_update(
    booking,
    user,
    *,
    time_changed: bool,
    cancelled: bool,
) -> str | None:
    if not _is_calendly_booking(booking):
        return None

    integration = resolve_calendly_for_booking(
        booking.workspace, _integration_user_for_booking(booking, user)
    )
    if not integration:
        return "Calendly is not connected"

    if cancelled:
        ok, err = cancel_calendly_scheduled_event(
            integration,
            booking.calendly_event_uri,
            reason="Cancelled from demo booking",
        )
        if not ok:
            return err or "Failed to cancel Calendly event"
        return None

    if not time_changed:
        return None

    ok, err = cancel_calendly_scheduled_event(
        integration,
        booking.calendly_event_uri,
        reason="Rescheduled from demo booking",
    )
    if not ok:
        return err or "Failed to cancel Calendly event"

    event_type_uri = (booking.calendly_event_type_uri or "").strip()
    if not event_type_uri:
        return (
            "Calendly event was cancelled. Rebook manually in Calendly "
            "(rescheduling via API requires the original event type)."
        )

    start_iso = booking.start_time
    if timezone.is_aware(start_iso):
        start_iso = start_iso.astimezone(dt_timezone.utc)
    start_str = start_iso.strftime("%Y-%m-%dT%H:%M:%S") + "Z"

    resource, err = create_calendly_invitee_booking(
        integration,
        event_type_uri=event_type_uri,
        start_time=start_str,
        invitee_email=booking.lead_email or "",
        invitee_name=booking.lead_name or "",
        timezone=booking.timezone or None,
    )
    if err or not resource:
        return err or "Failed to rebook Calendly event"

    booking.calendly_event_uri = resource.get("event_uri") or None
    booking.calendly_invitee_uri = resource.get("invitee_uri") or ""
    if resource.get("meeting_url"):
        booking.meeting_link = resource["meeting_url"]
    booking.save(
        update_fields=[
            "calendly_event_uri",
            "calendly_invitee_uri",
            "meeting_link",
            "updated_at",
        ]
    )
    return None


def _sync_calendly_delete(booking, user) -> str | None:
    if not _is_calendly_booking(booking):
        return None
    integration = resolve_calendly_for_booking(
        booking.workspace, _integration_user_for_booking(booking, user)
    )
    if not integration:
        return "Calendly is not connected"
    ok, err = cancel_calendly_scheduled_event(
        integration,
        booking.calendly_event_uri,
        reason="Deleted from demo booking",
    )
    if not ok:
        return err or "Failed to cancel Calendly event"
    return None


def sync_demo_booking_after_update(
    workspace,
    booking,
    user,
    *,
    time_changed: bool = False,
    title_changed: bool = False,
    status_changed: bool = False,
) -> list[str]:
    """
    Push demo booking changes to external systems after local save.
    Returns human-readable warnings (empty if all succeeded or N/A).
    """
    warnings: list[str] = []
    cancelled = _booking_cancelled(booking)

    for label, err in (
        ("Google Calendar", _sync_google_on_update(
            booking, user, time_changed=time_changed, title_changed=title_changed
        )),
        ("Calendly", _sync_calendly_on_update(
            booking,
            user,
            time_changed=time_changed,
            cancelled=cancelled and status_changed,
        )),
    ):
        if err:
            warnings.append(f"{label}: {err}")

    if cancelled:
        hs_err = cancel_demo_booking_in_hubspot(workspace, booking)
        if hs_err:
            warnings.append(f"HubSpot: {hs_err}")
    else:
        _, hs_err = sync_demo_booking_to_hubspot(workspace, booking)
        if hs_err:
            warnings.append(f"HubSpot: {hs_err}")

    return warnings


def sync_demo_booking_before_delete(workspace, booking, user) -> list[str]:
    """Cancel/delete linked external events before removing the local booking."""
    warnings: list[str] = []

    for label, err in (
        ("Google Calendar", _sync_google_delete(booking, user)),
        ("Calendly", _sync_calendly_delete(booking, user)),
        ("HubSpot", cancel_demo_booking_in_hubspot(workspace, booking)),
    ):
        if err:
            warnings.append(f"{label}: {err}")

    return warnings
