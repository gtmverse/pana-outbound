"""Ticket holders in the CRM: each paid or free ticket links its holder to a Lead.

Uses the same identity rules as form registration (Name + Company, then email),
so a buyer who already exists is recaptured instead of duplicated. Never breaks
checkout: failures are logged and the ticket stays valid.
"""

from __future__ import annotations

import logging

from django.db import transaction

from apps.events.models.hosting import EventParticipant

logger = logging.getLogger(__name__)

LEAD_SOURCE = "ticket"


def _person_for(email: str, first_name: str, defaults: dict):
    from apps.leads.models.person import Person
    from apps.leads.services.person_identity import find_person_by_email, person_matches_first_name
    from apps.leads.services.person_merge import get_or_create_person_by_email

    holder = find_person_by_email(email) if email else None
    if holder and person_matches_first_name(holder, first_name):
        return holder
    if email and holder is None:
        person, _ = get_or_create_person_by_email(email, defaults=defaults)
        return person
    # The email belongs to someone captured under another name: a person of their own.
    return Person.objects.create(**defaults)


def ensure_lead(participant: EventParticipant, *, source: str = LEAD_SOURCE, via: str = "Ticket purchase"):
    """Create or recapture the lead for a ticket holder and link it. Returns the lead or None."""
    if participant.lead_id or not participant.email:
        return participant.lead if participant.lead_id else None
    try:
        with transaction.atomic():
            return _ensure_lead(participant, source=source, via=via)
    except Exception:
        logger.exception("Ticket holder lead sync failed for participant %s", participant.id)
        return None


def _ensure_lead(participant: EventParticipant, *, source: str = LEAD_SOURCE, via: str = "Ticket purchase"):
    from apps.leads.models.lead import Lead
    from apps.leads.services.lead_activity_log import log_lead_created
    from apps.leads.services.lead_dedup import find_duplicate_lead
    from apps.leads.services.lead_recapture import recapture_lead
    from apps.leads.services.lead_status_service import get_default_status_slug

    event = participant.event
    first_name = participant.first_name or participant.email.split("@")[0]
    display_name = f"{first_name} {participant.last_name}".strip()
    order = participant.order
    raw_payload = {
        "ticket_code": participant.ticket_code,
        "ticket_type": participant.ticket_type.name if participant.ticket_type_id else "",
        "order_number": order.number if order else "",
    }
    fields = {
        "first_name": first_name,
        "last_name": participant.last_name,
        "display_name": display_name,
        "email": participant.email,
        "company": participant.company,
        "job_title": participant.job_title,
    }
    if participant.phone:
        fields["phone"] = participant.phone

    existing = find_duplicate_lead(
        participant.workspace_id,
        name=f"{participant.first_name} {participant.last_name}".strip() if participant.first_name else "",
        company=participant.company,
        email=participant.email,
        event_id=event.id,
    )
    if existing is not None:
        lead = recapture_lead(
            existing,
            incoming_data={**fields, "event": event, "source": source, "raw_payload": raw_payload},
            source=source,
        )
    else:
        person = _person_for(
            participant.email,
            participant.first_name,
            {
                "full_name": display_name,
                "current_company": participant.company,
                "first_seen_event": event,
                "last_seen_event": event,
                "total_events_attended": 1,
            },
        )
        lead = Lead.objects.create(
            workspace_id=participant.workspace_id,
            workspace_assignment_source="explicit",
            person=person,
            event=event,
            source=source,
            status=get_default_status_slug(participant.workspace_id),
            raw_payload=raw_payload,
            **fields,
        )
        log_lead_created(lead, via=via)

    # One participant per lead per event: never steal a lead another attendee row holds.
    if EventParticipant.objects.filter(event=event, lead=lead).exclude(pk=participant.pk).exists():
        return lead
    EventParticipant.objects.filter(pk=participant.pk).update(lead=lead)
    participant.lead = lead

    try:
        from apps.email_campaigns.services.enrollment import handle_lead_event_registered

        handle_lead_event_registered(lead)
    except Exception:
        logger.exception("Sequence registration transition failed for ticket lead %s", lead.id)
    return lead
