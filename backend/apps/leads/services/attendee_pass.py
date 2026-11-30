"""Issue attendee passes (badge URL + QR) after form registration."""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING

from apps.leads.services.badge_qr import build_attendee_badge_email_fields
from apps.qr.utils import build_badge_public_url

if TYPE_CHECKING:
    from apps.events.models.event import Event
    from apps.leads.models import Lead
    from apps.workspaces.models import Workspace

logger = logging.getLogger(__name__)

REGISTRATION_EMAIL_ACTION = "event_registration_email"

# Lead.source / event_lead_source values that mean the person registered via a form.
REGISTRATION_LEAD_SOURCES = frozenset({"form"})
#: Accepting a WhatsApp invitation is a registration for this event, so it earns
#: a pass like any other. `source` still records the channel they came in by;
#: this records how they joined *this* event.
#: An organiser adding someone to the attendee list registers them too.
MANUAL_REGISTRATION_EVENT_LEAD_SOURCE = "manual_registration"
REGISTRATION_EVENT_LEAD_SOURCES = frozenset(
    {"registration_form", "whatsapp_rsvp", MANUAL_REGISTRATION_EVENT_LEAD_SOURCE}
)


def event_supports_attendee_pass(event: "Event | None") -> bool:
    """
    Check-in passes are for workspace-hosted (owned) events only.

    Sponsored / third-party events should not issue or display attendee passes.
    Legacy events with no event_participation still allow passes.
    """
    if not event:
        return False
    custom = getattr(event, "custom_fields_data", None)
    if not isinstance(custom, dict):
        return True
    participation = custom.get("event_participation")
    if participation is None or participation == "":
        return True
    return str(participation).strip().lower() == "owned"


def lead_is_event_registrant(lead: "Lead") -> bool:
    """True when the lead came from event registration (not booth/CSV/manual capture)."""
    source = (getattr(lead, "source", None) or "").strip().lower()
    if source in REGISTRATION_LEAD_SOURCES:
        return True
    event_lead_source = (getattr(lead, "event_lead_source", None) or "").strip().lower()
    return event_lead_source in REGISTRATION_EVENT_LEAD_SOURCES


def lead_should_expose_attendee_pass(lead: "Lead") -> bool:
    """Whether CRM/API should surface a check-in pass for this lead."""
    slug = (getattr(lead, "slug", None) or "").strip()
    event_id = getattr(lead, "event_id", None)
    if not slug or not event_id:
        return False
    if not lead_is_event_registrant(lead):
        return False
    event = getattr(lead, "event", None)
    if event is None:
        from apps.events.models.event import Event

        event = (
            Event.objects.filter(pk=event_id)
            .only("id", "custom_fields_data")
            .first()
        )
    return event_supports_attendee_pass(event)


def attendee_display_name(lead: "Lead") -> str:
    display = (getattr(lead, "display_name", None) or "").strip()
    if display:
        return display
    parts = [
        (getattr(lead, "first_name", None) or "").strip(),
        (getattr(lead, "last_name", None) or "").strip(),
    ]
    name = " ".join(p for p in parts if p)
    if name:
        return name
    email = (getattr(lead, "email", None) or "").strip()
    return email.split("@")[0] if email else "Attendee"


def _format_event_date(value) -> str | None:
    if not value:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def build_attendee_pass_payload(
    lead: "Lead",
    *,
    require_eligibility: bool = True,
) -> dict:
    """
    Public-safe pass metadata for API responses and thank-you screens.

    By default only returns a payload for registered attendees on hosted events.
    Pass require_eligibility=False only for internal diagnostics.
    """
    slug = (getattr(lead, "slug", None) or "").strip()
    event_id = getattr(lead, "event_id", None)
    if not slug or not event_id:
        return {}
    if require_eligibility and not lead_should_expose_attendee_pass(lead):
        return {}

    badge_url = build_badge_public_url(
        str(event_id),
        slug,
        workspace=getattr(lead, "workspace", None),
    )
    event = getattr(lead, "event", None)
    checked_in = bool((lead.custom_fields_data or {}).get("checked_in"))

    payload = {
        "badge_slug": slug,
        "event_id": str(event_id),
        "badge_url": badge_url,
        # The QR holds only the pass code; scanners resolve it within the event.
        "qr_value": slug,
        "attendee_name": attendee_display_name(lead),
        "attendee": _badge_attendee(lead),
        "checked_in": checked_in,
    }
    if event:
        payload["event"] = {
            "id": str(event.id),
            "name": event.name,
            "start_date": _format_event_date(event.start_date),
            "end_date": _format_event_date(event.end_date),
            "start_time": _format_event_time(getattr(event, "start_time", None)),
            "venue_name": getattr(event, "venue_name", "") or "",
            "city": getattr(event, "city", "") or "",
            **_badge_branding(event),
        }
    return payload


def _format_event_time(value) -> str | None:
    return value.strftime("%H:%M") if value else None


def _badge_attendee(lead: "Lead") -> dict:
    """Who the badge is for: company, title and role (from the hosting record when there is one)."""
    company = (getattr(lead, "company", None) or "").strip()
    job_title = (getattr(lead, "job_title", None) or "").strip()
    role, role_label = "attendee", "Attendee"
    try:
        from apps.events.models.hosting import EventParticipant

        participant = (
            EventParticipant.objects.filter(event_id=lead.event_id, lead=lead)
            .only("role", "company", "job_title")
            .first()
        )
    except Exception:
        participant = None
    if participant is not None:
        role = participant.role
        role_label = participant.get_role_display()
        company = (participant.company or "").strip() or company
        job_title = (participant.job_title or "").strip() or job_title
    return {"company": company, "job_title": job_title, "role": role, "role_label": role_label}


def _badge_branding(event) -> dict:
    """Logo, organiser name and accent colour so the badge matches the event page."""
    workspace = getattr(event, "workspace", None)
    logo_url = None
    try:
        if workspace is not None and workspace.logo:
            logo_url = workspace.logo.preview_url
    except Exception:
        logo_url = None
    accent = ""
    try:
        from apps.events.api.serializers import _resolved_public_landing_document

        theme = (_resolved_public_landing_document(event) or {}).get("theme") or {}
        accent = str(theme.get("accent_hex") or "").strip()
    except Exception:
        accent = ""
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", accent):
        accent = ""
    from apps.events.services.badge_design import sanitize_badge_design

    return {
        "logo_url": logo_url,
        "cover_image": getattr(event, "cover_image", "") or "",
        "organizer_name": getattr(workspace, "name", "") or "",
        "accent_hex": accent,
        "badge_design": sanitize_badge_design(getattr(event, "badge_design", None)),
    }


def _registration_email_delivered(results: list) -> bool:
    """True when at least one trigger send returned a Resend message id."""
    for row in results or []:
        result = row.get("result") if isinstance(row, dict) else None
        if not isinstance(result, dict):
            continue
        if result.get("error"):
            continue
        if result.get("id"):
            return True
    return False


def _registration_email_off_reason(workspace: "Workspace") -> str:
    """Why no enabled registration trigger matched, in words an admin can act on."""
    from apps.emails.models import EmailTrigger

    triggers = list(
        EmailTrigger.objects.filter(
            template__workspace=workspace,
            trigger_type="event_registration",
        ).select_related("template")
    )
    if not triggers:
        return "Registration email skipped: no 'Event registration' email trigger."
    names = ", ".join(sorted({f"'{t.template.name}'" for t in triggers}))
    if not any(t.is_enabled for t in triggers):
        return (
            f"Registration email skipped: the 'Event registration' trigger on {names} "
            "is turned off."
        )
    return (
        f"Registration email skipped: template {names} is inactive. "
        "Activate it in Settings → Email templates."
    )


def _log_registration_email_not_sent(
    lead: "Lead",
    workspace: "Workspace",
    *,
    skipped: bool,
    reason: str,
) -> None:
    """Leave a Send logs row when the registration email never reached a mailbox."""
    try:
        from apps.email_campaigns.models import EmailSendLog, SendLogSource
        from apps.email_campaigns.models.send_log import SendLogStatus

        EmailSendLog.objects.create(
            workspace_id=workspace.id,
            lead=lead,
            recipient_email=(lead.email or "").strip(),
            source=SendLogSource.EVENT_TRIGGER,
            status=SendLogStatus.SKIPPED if skipped else SendLogStatus.FAILED,
            error_message=reason[:2000],
        )
    except Exception:
        logger.exception("Could not record registration email outcome for lead %s", lead.id)
    logger.warning("Lead %s: %s", lead.id, reason)


def registration_email_already_sent(lead: "Lead") -> bool:
    """True when a registration confirmation email was already sent for this event."""
    if not lead.event_id:
        return False

    from apps.leads.models.activity import LeadActivity

    return LeadActivity.objects.filter(
        lead=lead,
        action=REGISTRATION_EMAIL_ACTION,
        changes__event_id=str(lead.event_id),
    ).exists()


def mark_registration_email_sent(lead: "Lead", *, user=None) -> None:
    from apps.leads.models.activity import LeadActivity
    from apps.leads.services.person_event_history import _serialize_event_date

    if not lead.event_id:
        return

    event = getattr(lead, "event", None)
    event_name = (
        (event.name if event else None) or lead.event_name or "Event"
    ).strip()
    LeadActivity.objects.create(
        lead=lead,
        user=user,
        action=REGISTRATION_EMAIL_ACTION,
        details=f"Registration confirmation sent for {event_name}",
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


def _sync_lead_event_snapshots(lead: "Lead") -> None:
    event = getattr(lead, "event", None)
    if not event:
        return
    updates: list[str] = []
    if not lead.event_name and event.name:
        lead.event_name = event.name
        updates.append("event_name")
    if not lead.event_date and event.start_date:
        lead.event_date = event.start_date
        updates.append("event_date")
    if updates:
        lead.save(update_fields=updates + ["updated_at"])



def issue_attendee_pass_for_lead(
    lead: "Lead",
    *,
    workspace: "Workspace | None" = None,
    send_email: bool = True,
) -> dict:
    """
    After a form converts to a lead with an event:
    - sync event snapshots on the lead
    - log attendance activity (once per event)
    - send event_registration confirmation (once per event)
    """
    if not lead or not lead.slug:
        return {}

    workspace = workspace or getattr(lead, "workspace", None)
    event: Event | None = getattr(lead, "event", None)

    _sync_lead_event_snapshots(lead)

    if lead.event_id:
        from apps.leads.services.lead_event_attendance import log_lead_event_attendance

        log_lead_event_attendance(lead)

    if event and not event_supports_attendee_pass(event):
        logger.info(
            "Skipping attendee pass for lead %s — event %s is not a hosted event",
            lead.id,
            lead.event_id,
        )
        return {}

    payload = build_attendee_pass_payload(lead)
    if not payload:
        return payload

    should_send = (
        send_email
        and event
        and workspace
        and (lead.email or "").strip()
        and not registration_email_already_sent(lead)
    )
    if should_send:
        badge_url = payload["badge_url"]
        badge_slug = payload.get("badge_slug") or lead.slug
        attendee_data = {
            "name": payload["attendee_name"],
            "email": lead.email.strip(),
            **build_attendee_badge_email_fields(
                badge_url,
                badge_slug=badge_slug,
                event_id=str(lead.event_id),
            ),
        }
        try:
            from apps.emails.services.defaults import ensure_event_registration_template
            from apps.emails.services.trigger_service import on_event_registration

            ensure_event_registration_template(workspace)
            results = on_event_registration(event, attendee_data, workspace)
            if _registration_email_delivered(results):
                mark_registration_email_sent(lead)
            elif not results:
                # No trigger matched, so nothing was attempted and nothing
                # logged. Record why, or Send logs shows no trace at all.
                _log_registration_email_not_sent(
                    lead,
                    workspace,
                    skipped=True,
                    reason=_registration_email_off_reason(workspace),
                )
            else:
                logger.info(
                    "Registration email not delivered for lead %s (see send log)",
                    lead.id,
                )
        except Exception as exc:
            logger.exception(
                "Failed to send event registration email for lead %s",
                lead.id,
            )
            _log_registration_email_not_sent(
                lead,
                workspace,
                skipped=False,
                reason=f"Registration email could not be sent: {exc}",
            )
    elif (
        send_email
        and lead.event_id
        and (lead.email or "").strip()
        and registration_email_already_sent(lead)
    ):
        logger.info(
            "Skipping registration email for lead %s — already sent for event %s",
            lead.id,
            lead.event_id,
        )


    return payload
