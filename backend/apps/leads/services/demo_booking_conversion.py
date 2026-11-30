"""Convert demo bookings to leads; workspace settings for auto-conversion."""

from datetime import datetime

from apps.emails.services.trigger_service import on_lead_created, on_lead_created_internal
from apps.leads.models import DemoBooking, Lead, Person
from apps.leads.services.person_merge import get_or_create_person_by_email


def get_demo_bookings_settings(workspace):
    meta = workspace.metadata if isinstance(workspace.metadata, dict) else {}
    block = meta.get("demo_bookings") if isinstance(meta.get("demo_bookings"), dict) else {}
    return {
        "auto_convert_to_lead": bool(block.get("auto_convert_to_lead", False)),
    }


def set_demo_bookings_settings(workspace, *, auto_convert_to_lead=None):
    meta = dict(workspace.metadata or {})
    block = dict(meta.get("demo_bookings") or {})
    if auto_convert_to_lead is not None:
        block["auto_convert_to_lead"] = bool(auto_convert_to_lead)
    meta["demo_bookings"] = block
    workspace.metadata = meta
    workspace.save(update_fields=["metadata", "updated_at"])
    return get_demo_bookings_settings(workspace)


def lead_source_from_demo_booking(booking):
    """
    Map demo booking origin to Lead.source.
    Never use manual — preserve Calendly, Google Meet, and other demo channels.
    """
    booking_source = (booking.source or "").strip().lower()
    mode = (booking.mode or "").strip().lower()

    if booking_source == "calendly" or mode == "calendly":
        return "calendly"
    if mode == "hubspot":
        return "crm"
    if mode == "google_meet":
        return "google_meet"
    if mode == "virtual" and (booking.calendar_event_id or "").strip():
        return "google_meet"
    if booking_source == "qr_form":
        return "qr"
    if booking_source == "badge_scan":
        return "ocr"
    if booking_source == "hubspot":
        return "crm"
    if booking_source == "imported":
        return "csv"
    return "demo_booking"


def _event_channel_from_workspace_event(ev):
    if not ev:
        return ""
    if getattr(ev, "event_type_id", None) and ev.event_type:
        return getattr(ev.event_type, "name", "") or ""
    if getattr(ev, "category_id", None) and ev.category:
        return getattr(ev.category, "name", "") or ""
    return ""


def _apply_demo_booking_source_to_lead(lead, booking):
    """Keep lead metadata aligned with the demo booking origin without overwriting existing capture source."""
    mapped = lead_source_from_demo_booking(booking)
    update_fields = ["raw_payload", "demo_booking_id", "updated_at"]

    if not lead.source:
        lead.source = mapped
        update_fields.append("source")

    payload = dict(lead.raw_payload or {})
    payload.update(
        {
            "booking_id": str(booking.id),
            "demo_booking_source": booking.source,
            "demo_booking_mode": booking.mode,
            "converted_from": "demo_booking",
        }
    )
    lead.raw_payload = payload
    if not lead.demo_booking_id:
        lead.demo_booking_id = str(booking.id)
    lead.save(update_fields=list(dict.fromkeys(update_fields)))
    return lead


def apply_demo_engagement_to_lead(lead, booking):
    """
    After a demo is linked to an existing lead:
    - preserve Lead.source (first capture)
    - set demo_booking_id / payload
    - update latest-touch attribution from the demo channel
    - promote Pana lifecycle to Demo Booked
    """
    if not lead or not booking:
        return lead

    _apply_demo_booking_source_to_lead(lead, booking)

    try:
        from apps.leads.services.attribution import (
            apply_latest_touch,
            map_capture_method,
            map_event_lead_source,
        )
        from apps.leads.services.lifecycle import promote_demo_booked

        engagement_source = lead_source_from_demo_booking(booking)
        latest_fields = apply_latest_touch(
            lead,
            event_source=map_event_lead_source(engagement_source),
            capture_method=map_capture_method(engagement_source),
            activity_source=map_event_lead_source(engagement_source),
            source_channel="event" if lead.event_id else "outbound",
            source_medium="demo",
            source_platform="Pana",
            campaign=lead.event_name or booking.event_name or "",
            touched_at=booking.start_time or booking.created_at,
        )
        if latest_fields:
            lead.save(update_fields=[*latest_fields, "updated_at"])

        promote_demo_booked(
            lead,
            booked_at=booking.start_time or booking.created_at,
            source="demo",
        )
    except Exception:
        pass

    return lead


def _existing_lead_for_booking(booking, person):
    """The contact this booking belongs to, if this email was already captured."""
    from apps.integrations.services.crm_sync.upsert import find_lead_by_workspace_email

    email = (booking.lead_email or "").strip()
    if email:
        lead = find_lead_by_workspace_email(booking.workspace_id, email)
        if lead is not None:
            return lead
    if person is not None and getattr(person, "id", None):
        return (
            Lead.objects.filter(workspace_id=booking.workspace_id, person_id=person.id)
            .order_by("captured_at")
            .first()
        )
    return None


def _merge_booking_into_lead(lead, booking, user, first_name, last_name):
    """
    Write the booking onto an existing contact.

    Name and email update when the booking has them. Phone, notes, and custom
    fields that the booking does not include stay as they are. Calendly question
    answers are appended as a note.
    """
    from apps.leads.services.lead_activity_log import log_contact_sync, snapshot_lead_fields
    from apps.leads.services.lead_notes import add_lead_note
    from apps.leads.services.lead_recapture import merge_incoming_lead_fields

    before = snapshot_lead_fields(lead)
    incoming = {
        "first_name": first_name,
        "last_name": last_name,
        "display_name": booking.lead_name or "",
        "company": booking.company or "",
        "email": booking.lead_email or "",
    }
    update_fields, _changes = merge_incoming_lead_fields(lead, incoming)
    if update_fields:
        for field, value in update_fields.items():
            setattr(lead, field, value)
        lead.save(update_fields=[*update_fields.keys(), "updated_at"])

    incoming_notes = (booking.notes or "").strip()
    if incoming_notes:
        add_lead_note(lead=lead, body=incoming_notes, created_by=user, sync_legacy=True)

    apply_demo_engagement_to_lead(lead, booking)
    booking.lead = lead
    if lead.person_id:
        booking.person = lead.person
    booking.save(update_fields=["lead", "person", "updated_at"])
    lead.refresh_from_db()
    source = lead_source_from_demo_booking(booking)
    label = "Calendly" if source == "calendly" else (source or "demo booking").replace("_", " ")
    log_contact_sync(
        lead,
        user=user,
        source_label=label,
        before=before,
        force=True,
    )
    return lead


def convert_demo_booking_to_lead(booking, user):
    """
    Convert a demo booking to a lead. Returns (lead, None) on success.
    Returns (None, error_code) when skipped or failed.
    """
    if booking.lead_id:
        lead = booking.lead
        if lead is not None:
            apply_demo_engagement_to_lead(lead, booking)
        return lead, "already_converted"

    booking = (
        DemoBooking.objects.select_related(
            "workspace_event",
            "workspace_event__event_type",
            "workspace_event__category",
        )
        .filter(pk=booking.pk)
        .first()
    )
    if not booking:
        return None, "not_found"

    person, person_created = get_or_create_person_by_email(
        booking.lead_email,
        defaults={
            "full_name": booking.lead_name,
            "current_company": booking.company or "",
            "first_seen_event": None,
            "last_seen_event": None,
            "total_events_attended": 0,
        },
    )
    if not person_created:
        if booking.lead_name:
            person.full_name = booking.lead_name
        if booking.company:
            person.current_company = booking.company
        person.save()

    name_parts = (booking.lead_name or "").split(" ", 1)
    first_name = name_parts[0] if name_parts else (booking.lead_name or "")
    last_name = name_parts[1] if len(name_parts) > 1 else ""

    ws_ev = booking.workspace_event
    existing = _existing_lead_for_booking(booking, person)
    if existing is not None:
        return _merge_booking_into_lead(existing, booking, user, first_name, last_name), None

    lead_event = ws_ev if ws_ev else None
    event_name_snap = ws_ev.name if ws_ev else ""
    event_date_snap = ws_ev.start_date if ws_ev else None
    event_channel_snap = _event_channel_from_workspace_event(ws_ev)

    lead_source = lead_source_from_demo_booking(booking)

    # Build then save so we can set _skip_email_trigger before post_save.
    # Conversion owns lead_created / lead_created_internal below; without this
    # flag the Lead signal also fires for sources like calendly and doubles emails.
    lead = Lead(
        workspace=booking.workspace,
        workspace_assignment_source="explicit",
        event=lead_event,
        person=person,
        event_name=event_name_snap,
        event_date=event_date_snap,
        event_channel=event_channel_snap,
        source=lead_source,
        captured_by=user,
        captured_at=datetime.now(),
        first_name=first_name,
        last_name=last_name,
        display_name=booking.lead_name,
        company=booking.company or "",
        job_title="",
        email=booking.lead_email,
        phone="",
        country="",
        city="",
        notes=booking.notes or "",
        demo_booking_id=str(booking.id),
        status="qualified",
        consent_given=True,
        consent_at=booking.created_at,
        raw_payload={
            "booking_id": str(booking.id),
            "demo_booking_event_name": booking.event_name,
            "workspace_event_id": str(ws_ev.id) if ws_ev else None,
            "start_time": booking.start_time.isoformat(),
            "end_time": booking.end_time.isoformat(),
            "timezone": booking.timezone,
            "mode": booking.mode,
            "source": booking.source,
            "demo_booking_source": booking.source,
            "demo_booking_mode": booking.mode,
            "converted_from": "demo_booking",
            "meeting_link": booking.meeting_link or booking.calendly_meeting_url,
            "calendly_cancel_url": booking.calendly_cancel_url,
            "calendly_reschedule_url": booking.calendly_reschedule_url,
        },
    )
    lead._skip_email_trigger = True
    lead.save()

    from apps.leads.services.lead_activity_log import log_lead_created

    created_via = "Calendly" if lead_source == "calendly" else (lead_source or "demo booking").replace("_", " ")
    log_lead_created(lead, user=user, via=created_via)

    booking.lead = lead
    booking.person = person
    booking.save(update_fields=["lead", "person", "updated_at"])

    try:
        from apps.leads.services.attribution import apply_attribution_and_save
        from apps.leads.services.lifecycle import (
            promote_demo_booked,
            promote_from_lead,
        )

        apply_attribution_and_save(lead, created=True)
        promote_from_lead(lead, source="demo")
        promote_demo_booked(
            lead,
            booked_at=booking.start_time or booking.created_at,
            source="demo",
        )
    except Exception:
        pass

    try:
        on_lead_created(lead, booking.workspace)
    except Exception:
        pass
    try:
        on_lead_created_internal(lead, booking.workspace)
    except Exception:
        pass

    return lead, None


def maybe_auto_convert_demo_booking(booking, user):
    """Convert when workspace auto-convert is enabled. Returns lead or None."""
    if booking.lead_id:
        if booking.lead:
            apply_demo_engagement_to_lead(booking.lead, booking)
        return booking.lead
    settings = get_demo_bookings_settings(booking.workspace)
    if not settings.get("auto_convert_to_lead"):
        return None
    lead, err = convert_demo_booking_to_lead(booking, user)
    if err:
        return None
    return lead
