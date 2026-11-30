"""Registration, capacity, waitlist and check-in rules for owned events.

The existing flow stays in charge of leads, attendee passes and emails. This
module keeps an EventParticipant beside each registrant and decides the seat:
registered, pending approval, or waitlisted.
"""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING

from django.db import transaction
from django.utils import timezone

from apps.events.models.hosting import EventCheckInScan, EventHostingSettings, EventParticipant

if TYPE_CHECKING:
    from apps.events.models import Event
    from apps.forms.models import Form, FormSubmission
    from apps.leads.models import Lead

logger = logging.getLogger(__name__)

Status = EventParticipant.Status

# Form template registration_mode → hosting registration mode.
_FORM_MODE_TO_HOSTING = {
    "approval_required": EventHostingSettings.RegistrationMode.APPROVAL,
    "open": EventHostingSettings.RegistrationMode.OPEN,
}


def event_is_owned(event: "Event | None") -> bool:
    if event is None:
        return False
    from apps.forms.services.form_templates import is_owned_event

    return is_owned_event(event)


def _registration_form(event: "Event") -> "Form | None":
    form_id = (event.landing_page or {}).get("registration_form_id")
    if not form_id:
        return None
    from apps.forms.models import Form

    return Form.objects.filter(id=form_id, workspace_id=event.workspace_id).first()


def get_hosting_settings(event: "Event") -> EventHostingSettings:
    """Settings row for an event, created on first use.

    A new row starts from the registration form's mode, so a Meetup whose form
    needs approval keeps needing approval.
    """
    existing = EventHostingSettings.objects.filter(event=event).first()
    if existing:
        return existing
    mode = EventHostingSettings.RegistrationMode.OPEN
    form = _registration_form(event)
    if form is not None:
        from apps.forms.services.event_registration import registration_mode

        mode = _FORM_MODE_TO_HOSTING.get(registration_mode(form), mode)
    currency = (
        getattr(event, "default_expense_currency", None)
        or getattr(event, "allocated_budget_currency", None)
        or "USD"
    )
    # A workspace paid through Razorpay can only charge INR; start there.
    from apps.events.models.hosting import EventPayoutAccount
    from apps.events.services import payments

    account = EventPayoutAccount.objects.filter(workspace_id=event.workspace_id).first()
    allowed = payments.supported_currencies(account.gateway) if account else None
    if allowed and currency.upper()[:3] not in allowed:
        currency = sorted(allowed)[0]
    settings_row, _ = EventHostingSettings.objects.get_or_create(
        event=event,
        defaults={"registration_mode": mode, "currency": currency.upper()[:3]},
    )
    return settings_row


def sync_form_registration_mode(event: "Event", mode: str) -> None:
    """Keep the registration form's approval switch in line with the hosting mode."""
    form = _registration_form(event)
    if form is None:
        return
    form_settings = dict(form.settings or {})
    wanted = "approval_required" if mode == EventHostingSettings.RegistrationMode.APPROVAL else "open"
    if form_settings.get("registration_mode", "open") == wanted:
        return
    form_settings["registration_mode"] = wanted
    form.settings = form_settings
    form.save(update_fields=["settings", "updated_at"])


# ── Capacity ────────────────────────────────────────────────────────────────


def seats_taken(event: "Event") -> int:
    return EventParticipant.objects.filter(
        event=event,
        role__in=EventParticipant.SEATED_ROLES,
        status__in=EventParticipant.SEATED_STATUSES,
    ).count()


def seats_left(event: "Event", hosting: EventHostingSettings | None = None) -> int | None:
    hosting = hosting or get_hosting_settings(event)
    if hosting.capacity is None:
        return None
    return max(hosting.capacity - seats_taken(event), 0)


def _status_for_new_seat(event: "Event", role: str, hosting: EventHostingSettings) -> str:
    """Registered when a seat is free (or the role takes none), else waitlisted."""
    if role not in EventParticipant.SEATED_ROLES:
        return Status.REGISTERED
    left = seats_left(event, hosting)
    if left is None or left > 0:
        return Status.REGISTERED
    return Status.WAITLISTED


def initial_status(
    event: "Event",
    *,
    role: str = EventParticipant.Role.ATTENDEE,
    form: "Form | None" = None,
    hosting: EventHostingSettings | None = None,
) -> str:
    hosting = hosting or get_hosting_settings(event)
    needs_approval = hosting.registration_mode == EventHostingSettings.RegistrationMode.APPROVAL
    if form is not None and not needs_approval:
        from apps.forms.services.event_registration import registration_mode

        needs_approval = registration_mode(form) == "approval_required"
    if needs_approval:
        return Status.PENDING
    return _status_for_new_seat(event, role, hosting)


# ── Registration gate (public submit) ───────────────────────────────────────


def valid_invite(event: "Event", invite_token: str):
    """The invitation behind `invite_token` if it is real, for this event, and not declined."""
    token = (invite_token or "").strip()
    if not token:
        return None
    from apps.events.models.invitation import EventInvitation

    return (
        EventInvitation.objects.filter(event=event, token=token)
        .exclude(status="declined")
        .first()
    )


def registration_gate_error(
    event: "Event | None",
    *,
    access_code: str = "",
    invite_token: str = "",
    consents: dict | None = None,
) -> str | None:
    """Reason a public registration must be refused, or None.

    Only owned events with a settings row are checked, so events that never
    opened the hosting settings behave exactly as before.
    """
    if not event_is_owned(event):
        return None
    from apps.events.models.hosting import EventTicketType

    if EventTicketType.objects.filter(event=event, is_active=True).exists():
        return "This event uses tickets. Choose your tickets on the event page."
    hosting = EventHostingSettings.objects.filter(event=event).first()
    if hosting is None:
        return None
    if not hosting.registration_open:
        return "Registration for this event is closed."
    if hosting.registration_mode == EventHostingSettings.RegistrationMode.INVITE_ONLY and not valid_invite(event, invite_token):
        return "This event is invite only."
    expected = (hosting.access_code or "").strip()
    if expected and (access_code or "").strip().lower() != expected.lower():
        return "A valid access code is required to register."
    left = seats_left(event, hosting)
    if left == 0 and not hosting.waitlist_enabled:
        return "This event is full."
    consent = hosting.consent or {}
    if consent.get("terms_required") and (consent.get("terms_text") or consent.get("terms_url")):
        if not (consents or {}).get("terms"):
            return "Please accept the event terms to register."
    return None


def record_consents(participant: EventParticipant, consents: dict | None) -> None:
    """Keep what the person agreed to, with the wording they saw."""
    if not participant or not isinstance(consents, dict):
        return
    hosting = EventHostingSettings.objects.filter(event_id=participant.event_id).first()
    wording = (hosting.consent if hosting else None) or {}
    now = timezone.now().isoformat()
    recorded = dict(participant.consents or {})
    if "terms" in consents:
        recorded["terms"] = {
            "accepted": bool(consents.get("terms")),
            "text": wording.get("terms_text", ""),
            "url": wording.get("terms_url", ""),
            "at": now,
        }
    if "marketing" in consents:
        recorded["marketing"] = {
            "accepted": bool(consents.get("marketing")),
            "text": wording.get("marketing_text", ""),
            "at": now,
        }
    participant.consents = recorded
    participant.save(update_fields=["consents", "updated_at"])


# ── Participants ────────────────────────────────────────────────────────────


def _identity_from_lead(lead: "Lead") -> dict:
    return {
        "first_name": (lead.first_name or "")[:150],
        "last_name": (lead.last_name or "")[:150],
        "email": (lead.email or "").strip().lower(),
        "phone": (lead.phone or "")[:50],
        "company": (lead.company or "")[:150],
        "job_title": (lead.job_title or "")[:150],
    }


def _source_for_lead(lead: "Lead", default: str) -> str:
    if (getattr(lead, "event_lead_source", "") or "") == "whatsapp_rsvp":
        return EventParticipant.Source.WHATSAPP
    return default


@transaction.atomic
def register_participant_for_lead(
    lead: "Lead",
    *,
    event: "Event",
    form: "Form | None" = None,
    submission: "FormSubmission | None" = None,
    source: str = EventParticipant.Source.FORM,
) -> EventParticipant:
    """Create (or find) the participant for a registrant lead. Idempotent.

    A person already on the event is never moved backwards: someone checked in
    who registers again stays checked in.
    """
    # Two people taking the last free seat at once: the second waits here, then
    # counts the first one's seat and goes to the waitlist (or is refused upstream).
    get_hosting_settings(event)
    EventHostingSettings.objects.select_for_update().filter(event=event).first()
    existing = (
        EventParticipant.objects.select_for_update()
        .filter(event=event, lead=lead)
        .first()
    )
    if existing is None and lead.email:
        existing = (
            EventParticipant.objects.select_for_update()
            .filter(event=event, lead__isnull=True, email__iexact=lead.email.strip())
            .first()
        )
    if existing is not None:
        changed = []
        if existing.lead_id is None:
            existing.lead = lead
            changed.append("lead")
        if submission is not None and existing.form_submission_id is None:
            existing.form_submission = submission
            changed.append("form_submission")
        if existing.status in (Status.CANCELLED, Status.DECLINED, Status.INVITED):
            existing.status = initial_status(event, role=existing.role, form=form)
            existing.cancelled_at = None
            existing.registered_at = timezone.now()
            changed += ["status", "cancelled_at", "registered_at"]
        if changed:
            existing.save(update_fields=changed + ["updated_at"])
        return existing

    hosting = get_hosting_settings(event)
    status = initial_status(event, form=form, hosting=hosting)
    answers = {}
    if submission is not None and isinstance(submission.data, dict):
        answers = dict(submission.data)
    return EventParticipant.objects.create(
        event=event,
        workspace_id=event.workspace_id,
        lead=lead,
        form_submission=submission,
        source=_source_for_lead(lead, source),
        status=status,
        answers=answers,
        registered_at=timezone.now(),
        **_identity_from_lead(lead),
    )


def participant_for_lead(lead: "Lead") -> EventParticipant | None:
    if not lead or not lead.event_id:
        return None
    return EventParticipant.objects.filter(event_id=lead.event_id, lead=lead).first()


def _manual_registrant_lead(participant: EventParticipant):
    """Link a lead to someone the organiser added by hand and mark them as registered.

    The attendee pass email, the badge page and the Attendance tab only count
    registrant leads, so without this a manually added attendee got no QR and
    never showed up as checked in.
    """
    from apps.events.services import ticket_leads
    from apps.leads.models import Lead
    from apps.leads.services.attendee_pass import (
        MANUAL_REGISTRATION_EVENT_LEAD_SOURCE,
        lead_is_event_registrant,
    )

    lead = participant.lead or ticket_leads.ensure_lead(participant, source="manual", via="Added to attendee list")
    if lead is None:
        return None
    if not lead_is_event_registrant(lead):
        Lead.objects.filter(pk=lead.pk).update(event_lead_source=MANUAL_REGISTRATION_EVENT_LEAD_SOURCE)
        lead.event_lead_source = MANUAL_REGISTRATION_EVENT_LEAD_SOURCE
    return lead


def issue_pass(participant: EventParticipant) -> None:
    _issue_pass(participant)


def _issue_pass(participant: EventParticipant) -> None:
    """Send the existing attendee pass + confirmation email once a seat is confirmed."""
    lead = participant.lead
    if participant.source == EventParticipant.Source.MANUAL and participant.email:
        try:
            lead = _manual_registrant_lead(participant)
        except Exception:
            logger.exception("Lead for manually added participant %s failed", participant.id)
    if lead is None:
        return
    try:
        from apps.leads.services.attendee_pass import issue_attendee_pass_for_lead

        issue_attendee_pass_for_lead(lead, workspace=participant.event.workspace)
    except Exception:
        logger.exception("Attendee pass failed for participant %s", participant.id)


def promote_waitlist(event: "Event") -> list[EventParticipant]:
    """Move the oldest waitlisted people into free seats and confirm them."""
    hosting = get_hosting_settings(event)
    promoted: list[EventParticipant] = []
    with transaction.atomic():
        waiting = list(
            EventParticipant.objects.select_for_update()
            .filter(event=event, status=Status.WAITLISTED)
            .order_by("registered_at", "created_at")
        )
        for participant in waiting:
            if participant.role in EventParticipant.SEATED_ROLES:
                left = seats_left(event, hosting)
                if left is not None and left <= 0:
                    break
            participant.status = Status.REGISTERED
            participant.save(update_fields=["status", "updated_at"])
            promoted.append(participant)
    for participant in promoted:
        _issue_pass(participant)
    return promoted


def approve(participant: EventParticipant, *, user=None) -> EventParticipant:
    if participant.status not in (Status.PENDING, Status.DECLINED, Status.INVITED):
        return participant
    hosting = get_hosting_settings(participant.event)
    participant.status = _status_for_new_seat(participant.event, participant.role, hosting)
    participant.approved_at = timezone.now()
    participant.save(update_fields=["status", "approved_at", "updated_at"])
    if participant.status == Status.REGISTERED:
        _issue_pass(participant)
    return participant


def decline(participant: EventParticipant) -> EventParticipant:
    if participant.status in (Status.CHECKED_IN, Status.DECLINED):
        return participant
    held_seat = participant.holds_seat
    participant.status = Status.DECLINED
    participant.save(update_fields=["status", "updated_at"])
    if held_seat:
        promote_waitlist(participant.event)
    return participant


def cancel(participant: EventParticipant) -> EventParticipant:
    if participant.status in (Status.CANCELLED, Status.CHECKED_IN):
        return participant
    held_seat = participant.holds_seat
    participant.status = Status.CANCELLED
    participant.cancelled_at = timezone.now()
    participant.save(update_fields=["status", "cancelled_at", "updated_at"])
    if held_seat:
        promote_waitlist(participant.event)
    return participant


def set_status(participant: EventParticipant, status: str, *, user=None) -> EventParticipant:
    """Organiser override. Freed seats go to the waitlist."""
    if status == participant.status:
        return participant
    if status == Status.CHECKED_IN:
        return check_in(participant, user=user)[0]
    held_seat = participant.holds_seat
    participant.status = status
    fields = ["status", "updated_at"]
    if status == Status.CANCELLED:
        participant.cancelled_at = timezone.now()
        fields.append("cancelled_at")
    if status != Status.CHECKED_IN and participant.checked_in_at:
        participant.checked_in_at = None
        fields.append("checked_in_at")
    participant.save(update_fields=fields)
    if status == Status.REGISTERED:
        _issue_pass(participant)
    if held_seat and not participant.holds_seat:
        promote_waitlist(participant.event)
    return participant


# ── Check-in ────────────────────────────────────────────────────────────────

ScanResult = EventCheckInScan.Result
ScanChannel = EventCheckInScan.Channel


def record_scan(
    event: "Event",
    *,
    result: str,
    channel: str,
    participant: EventParticipant | None = None,
    user=None,
    detail: str = "",
    code: str = "",
) -> None:
    """Log one check-in attempt for attendance analytics. Never breaks a check-in."""
    try:
        EventCheckInScan.objects.create(
            event=event,
            participant=participant,
            result=result,
            channel=channel,
            detail=(detail or "")[:200],
            # Only unknown codes need the raw value; known ones point at a participant.
            code=(code or "")[:120] if result == ScanResult.UNKNOWN else "",
            scanned_by=user if getattr(user, "is_authenticated", False) else None,
        )
    except Exception:
        logger.exception("Could not record check-in scan for event %s", getattr(event, "id", None))



class CheckInRefused(Exception):
    def __init__(self, reason: str, participant: EventParticipant | None = None):
        super().__init__(reason)
        self.reason = reason
        self.participant = participant


_REFUSED_STATUSES = {
    Status.CANCELLED: "This ticket was cancelled.",
    Status.DECLINED: "This registration was declined.",
    Status.PENDING: "This registration is still waiting for approval.",
    Status.WAITLISTED: "This person is on the waitlist.",
    Status.INVITED: "This person has not accepted the invitation yet.",
}


def _mark_lead_checked_in(lead: "Lead", user=None) -> None:
    custom = dict(lead.custom_fields_data or {})
    if custom.get("checked_in"):
        return
    custom["checked_in"] = True
    lead.custom_fields_data = custom
    lead.save(update_fields=["custom_fields_data"])
    from apps.leads.services.lead_event_attendance import log_lead_checkin

    log_lead_checkin(lead, user=user)


def check_in(participant: EventParticipant, *, user=None) -> tuple[EventParticipant, bool]:
    """Check someone in. Returns (participant, already_checked_in)."""
    if participant.status == Status.CHECKED_IN:
        return participant, True
    reason = _REFUSED_STATUSES.get(participant.status)
    if reason:
        raise CheckInRefused(reason, participant)
    participant.status = Status.CHECKED_IN
    participant.checked_in_at = timezone.now()
    participant.checked_in_by = user if getattr(user, "is_authenticated", False) else None
    participant.save(update_fields=["status", "checked_in_at", "checked_in_by", "updated_at"])
    if participant.lead_id:
        try:
            _mark_lead_checked_in(participant.lead, user=participant.checked_in_by)
        except Exception:
            logger.exception("Lead check-in sync failed for participant %s", participant.id)
    return participant, False


def undo_check_in(participant: EventParticipant) -> EventParticipant:
    if participant.status != Status.CHECKED_IN:
        return participant
    participant.status = Status.REGISTERED
    participant.checked_in_at = None
    participant.checked_in_by = None
    participant.save(update_fields=["status", "checked_in_at", "checked_in_by", "updated_at"])
    if participant.lead_id:
        lead = participant.lead
        custom = dict(lead.custom_fields_data or {})
        if custom.pop("checked_in", None) is not None:
            lead.custom_fields_data = custom
            lead.save(update_fields=["custom_fields_data"])
    return participant


def sync_checkin_from_lead(lead: "Lead", user=None) -> None:
    """The staff scanner checked a lead in; mirror it on the participant."""
    participant = participant_for_lead(lead)
    if participant is None:
        return
    scan = {"channel": ScanChannel.MOBILE_APP, "participant": participant, "user": user}
    if participant.status == Status.CHECKED_IN:
        record_scan(participant.event, result=ScanResult.ALREADY, **scan)
        return
    if participant.status in _REFUSED_STATUSES:
        record_scan(
            participant.event,
            result=ScanResult.REFUSED,
            detail=_REFUSED_STATUSES[participant.status],
            **scan,
        )
        return
    record_scan(participant.event, result=ScanResult.CHECKED_IN, **scan)
    participant.status = Status.CHECKED_IN
    participant.checked_in_at = timezone.now()
    participant.checked_in_by = user if getattr(user, "is_authenticated", False) else None
    participant.save(update_fields=["status", "checked_in_at", "checked_in_by", "updated_at"])


_PORTAL_RE = re.compile(r"/my/([A-Za-z0-9]+)/?$")
_BADGE_RE = re.compile(r"/badge/[0-9a-fA-F-]{36}/([A-Za-z0-9_-]+)/?$")


def _resolve_code(qs, raw: str) -> EventParticipant | None:
    """Match a scanned value against `qs`: a ticket code, a pass code, or a portal/pass link."""
    value = (raw or "").strip()
    if not value:
        return None
    qs = qs.select_related("lead", "event", "ticket_type")
    path = value.split("?", 1)[0].split("#", 1)[0]
    portal = _PORTAL_RE.search(path)
    if portal:
        value = portal.group(1)
    else:
        badge = _BADGE_RE.search(path)
        if badge:
            value = badge.group(1)
    # Ticket codes and pass codes (lead slugs) are both globally unique.
    return (
        qs.filter(ticket_code__iexact=value).first()
        or qs.filter(lead__slug=value).first()
        or qs.filter(lead__slug__iexact=value).first()
    )


def resolve_participant_code(event: "Event", raw: str) -> EventParticipant | None:
    """Find a participant of `event` from a ticket code, a pass code, or a portal/pass link."""
    return _resolve_code(EventParticipant.objects.filter(event=event), raw)


def resolve_participant_in_workspace(workspace_id, raw: str) -> EventParticipant | None:
    """Same as resolve_participant_code, across every event in the workspace.

    Lets a scanner check someone in without first choosing the event: the code
    itself says which event the pass belongs to.
    """
    return _resolve_code(EventParticipant.objects.filter(workspace_id=workspace_id), raw)


# ── Links ───────────────────────────────────────────────────────────────────


def _share_base(event: "Event") -> str:
    from apps.qr.utils import get_public_share_base_url

    try:
        from apps.workspaces.services.public_host import get_workspace_share_base_url

        base = get_workspace_share_base_url(event.workspace)
    except Exception:
        base = get_public_share_base_url()
    return base.rstrip("/")


def portal_url(participant: EventParticipant) -> str:
    return f"{_share_base(participant.event)}/my/{participant.ticket_code}"


def invitation_for(participant: EventParticipant):
    """The email invitation for an invited participant, created on first use."""
    from apps.events.models.invitation import EventInvitation

    email = (participant.email or "").strip().lower()
    invite = EventInvitation.objects.filter(event=participant.event, email__iexact=email).exclude(status="declined").first()
    if invite is None:
        invite = EventInvitation.objects.create(
            event=participant.event,
            name=participant.display_name or email,
            email=email,
            channel="email",
        )
    return invite


def invite_url(participant: EventParticipant) -> str:
    invite = invitation_for(participant)
    return f"{_share_base(participant.event)}/e/{participant.event_id}?invite={invite.token}"


def send_invitation(participant: EventParticipant) -> bool:
    """Email an invited participant their personal registration link."""
    if not participant.email:
        return False
    event = participant.event
    try:
        from common.platform_email import send_platform_email

        when = ""
        if event.start_datetime:
            when = timezone.localtime(event.start_datetime).strftime("%-d %B %Y, %H:%M")
        elif event.start_date:
            when = event.start_date.strftime("%-d %B %Y")
        result = send_platform_email(
            "event_invitation",
            participant.email,
            {
                "name": participant.first_name or participant.display_name,
                "event_name": event.name,
                "event_when": when,
                "event_where": event.venue_name or "",
                "invite_link": invite_url(participant),
            },
        )
        return not (result or {}).get("error")
    except Exception:
        logger.exception("Invitation email failed for participant %s", participant.id)
        return False



def hosting_stats(event: "Event") -> dict:
    from django.db.models import Count

    hosting = get_hosting_settings(event)
    by_status = dict(
        EventParticipant.objects.filter(event=event)
        .values_list("status")
        .annotate(n=Count("id"))
        .values_list("status", "n")
    )
    taken = seats_taken(event)
    return {
        "capacity": hosting.capacity,
        "seats_taken": taken,
        "seats_left": None if hosting.capacity is None else max(hosting.capacity - taken, 0),
        "total": sum(by_status.values()),
        "by_status": by_status,
        "registered": by_status.get(Status.REGISTERED, 0) + by_status.get(Status.CHECKED_IN, 0),
        "checked_in": by_status.get(Status.CHECKED_IN, 0),
        "pending": by_status.get(Status.PENDING, 0),
        "waitlisted": by_status.get(Status.WAITLISTED, 0),
    }


def public_registration_state(event: "Event") -> dict | None:
    """What the public event page needs to know before someone registers.

    None for events that are not owned or have never set hosting rules, so
    their public payload is unchanged.
    """
    if not event_is_owned(event):
        return None
    hosting = EventHostingSettings.objects.filter(event=event).first()
    if hosting is None:
        return None
    from apps.events.services.ticketing import active_booth_packages, event_seats_remaining, event_sells_tickets

    sells_tickets = event_sells_tickets(event)
    left = event_seats_remaining(event) if sells_tickets else seats_left(event, hosting)
    return {
        "tickets": sells_tickets,
        "booths": active_booth_packages(event).exists(),
        "mode": hosting.registration_mode,
        "open": hosting.registration_open,
        "requires_access_code": bool((hosting.access_code or "").strip()),
        "capacity": hosting.capacity,
        "spots_left": left,
        "is_full": left == 0,
        "waitlist_enabled": hosting.waitlist_enabled,
        "consent": {
            k: v
            for k, v in (hosting.consent or {}).items()
            if k in ("terms_text", "terms_url", "terms_required", "marketing_text")
        },
    }
