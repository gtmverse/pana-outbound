"""Provisional OCR leads without email — enrich later, then merge if duplicate."""

from __future__ import annotations

import logging
from typing import Any, Optional

from django.db import transaction

from apps.attachments.models import Attachment
from apps.leads.models import Lead, Person
from apps.leads.models.card_scan import LeadCardScanItem
from apps.leads.models.asset_group import LeadAssetGroup
from apps.leads.services.lead_dedup import (
    find_existing_lead_for_email_and_event,
    find_existing_lead_for_email_in_workspace,
    normalize_lead_email,
)

logger = logging.getLogger(__name__)

RAW_NEEDS_EMAIL_KEY = "needs_email"
RAW_PROVISIONAL_OCR_KEY = "provisional_ocr"


def has_ocr_identity(fields: dict[str, Any]) -> bool:
    """True when OCR extracted enough to keep a contact without email."""
    return any(
        str(fields.get(key) or "").strip()
        for key in (
            "first_name",
            "last_name",
            "display_name",
            "company",
            "phone",
            "linkedin_url",
        )
    )


def lead_needs_email(lead: Lead) -> bool:
    payload = lead.raw_payload if isinstance(lead.raw_payload, dict) else {}
    return bool(payload.get(RAW_NEEDS_EMAIL_KEY))


def mark_lead_needs_email(lead: Lead) -> None:
    payload = dict(lead.raw_payload or {})
    payload[RAW_NEEDS_EMAIL_KEY] = True
    payload[RAW_PROVISIONAL_OCR_KEY] = True
    lead.raw_payload = payload
    lead.save(update_fields=["raw_payload", "updated_at"])


def clear_lead_needs_email(lead: Lead) -> None:
    payload = dict(lead.raw_payload or {})
    if RAW_NEEDS_EMAIL_KEY not in payload and RAW_PROVISIONAL_OCR_KEY not in payload:
        return
    payload.pop(RAW_NEEDS_EMAIL_KEY, None)
    payload.pop(RAW_PROVISIONAL_OCR_KEY, None)
    lead.raw_payload = payload
    lead.save(update_fields=["raw_payload", "updated_at"])


def create_provisional_person(*, fields: dict[str, Any]) -> Person:
    """Create a Person without primary_email for email-less OCR captures."""
    display = (
        (fields.get("display_name") or "").strip()
        or f"{fields.get('first_name', '')} {fields.get('last_name', '')}".strip()
    )
    return Person.objects.create(
        primary_email=None,
        full_name=display[:255],
        current_company=(fields.get("company") or "")[:255],
        current_title=(fields.get("job_title") or "")[:255],
        primary_phone=(fields.get("phone") or "")[:50],
        linkedin_url=(fields.get("linkedin_url") or "")[:500],
    )


def _find_other_lead_with_email(
    *,
    workspace_id,
    email: str,
    event_id,
    exclude_lead_id,
) -> Optional[Lead]:
    normalized = normalize_lead_email(email)
    if not normalized:
        return None

    if event_id:
        existing = find_existing_lead_for_email_and_event(
            workspace_id, normalized, event_id=event_id
        )
        if existing and str(existing.id) != str(exclude_lead_id):
            return existing

    existing = find_existing_lead_for_email_in_workspace(
        workspace_id,
        normalized,
        prefer_no_event=not event_id,
    )
    if existing and str(existing.id) != str(exclude_lead_id):
        return existing

    # Same email on another lead (any event) — still merge into workspace match.
    from apps.leads.services.lead_dedup import lead_email_match_q

    return (
        Lead.objects.filter(workspace_id=workspace_id)
        .filter(lead_email_match_q(normalized))
        .exclude(id=exclude_lead_id)
        .order_by("-captured_at")
        .first()
    )


def _reassign_lead_assets(*, from_lead: Lead, to_lead: Lead) -> None:
    from_id = str(from_lead.id)
    to_id = str(to_lead.id)
    Attachment.objects.filter(module="lead", module_id=from_id).update(
        module_id=to_id
    )
    LeadAssetGroup.objects.filter(lead_id=from_lead.id).update(lead_id=to_lead.id)
    LeadCardScanItem.objects.filter(lead_id=from_lead.id).update(lead_id=to_lead.id)


def resolve_provisional_lead_after_email(lead: Lead) -> Lead:
    """
    After a provisional lead gains an email (e.g. via enrichment), clear the
    needs_email flag and link the email to its person.

    A lead with a name + Company already has its identity, so an email
    shared with another lead does not make them one lead and the lead is kept.
    Only a lead without that identity is merged into a workspace lead with the
    same email.

    Returns the surviving lead (existing or self).
    """
    from apps.leads.services.lead_dedup import identity_name_of, lead_identity_key
    from apps.leads.services.person_identity import attach_email_to_person

    if not lead_needs_email(lead):
        return lead

    email = normalize_lead_email(lead.email)
    if not email:
        return lead

    other = None
    if not lead_identity_key(identity_name_of(lead), lead.company):
        other = _find_other_lead_with_email(
            workspace_id=lead.workspace_id,
            email=email,
            event_id=lead.event_id,
            exclude_lead_id=lead.id,
        )
    if not other:
        clear_lead_needs_email(lead)
        attach_email_to_person(lead.person if lead.person_id else None, email)
        return lead

    from apps.leads.services.lead_recapture import recapture_lead

    def _empty(value: Any) -> bool:
        if value is None:
            return True
        if isinstance(value, str):
            return not value.strip()
        if isinstance(value, (list, dict)):
            return len(value) == 0
        return False

    with transaction.atomic():
        candidates = {
            "first_name": lead.first_name,
            "last_name": lead.last_name,
            "display_name": lead.display_name,
            "company": lead.company,
            "job_title": lead.job_title,
            "phone": lead.phone,
            "website": lead.website,
            "linkedin_url": lead.linkedin_url,
            "notes": lead.notes,
            "event_interest_level": lead.event_interest_level,
            "interested_in": lead.interested_in,
            "decision_role": lead.decision_role,
            "decision_maker": lead.decision_maker,
            "purchase_timeline": lead.purchase_timeline,
            "deal_budget_range": lead.deal_budget_range,
            "company_size": lead.company_size,
            "customer_type": lead.customer_type,
            "preferred_contact_method": lead.preferred_contact_method,
            "next_action": lead.next_action,
            "detailed_next_action": lead.detailed_next_action,
            "follow_up_reminder": lead.follow_up_reminder,
            "next_follow_up_date": lead.next_follow_up_date,
        }
        # Fill-empty only — do not overwrite existing qualified fields.
        incoming: dict[str, Any] = {}
        for key, value in candidates.items():
            if _empty(value):
                continue
            if key == "decision_maker" and value is False:
                continue
            if not _empty(getattr(other, key, None)):
                continue
            incoming[key] = value
        if lead.assigned_to_id and not other.assigned_to_id:
            incoming["assigned_to"] = lead.assigned_to
        # Notes: append when both set
        if (lead.notes or "").strip() and (other.notes or "").strip():
            if lead.notes.strip() not in other.notes:
                incoming["notes"] = f"{other.notes.strip()}\n\n{lead.notes.strip()}"
        if lead.event_id and not other.event_id:
            incoming["event"] = lead.event
            incoming["event_name"] = lead.event_name
            incoming["event_date"] = lead.event_date

        survivor = recapture_lead(
            other,
            incoming_data=incoming,
            user=lead.captured_by,
            source=lead.source or "ocr",
        )
        _reassign_lead_assets(from_lead=lead, to_lead=survivor)

        provisional_person = lead.person
        provisional_id = lead.id
        person_id = provisional_person.id if provisional_person else None
        lead.delete()

        if person_id:
            still_used = Lead.objects.filter(person_id=person_id).exists()
            if not still_used:
                orphan = Person.objects.filter(id=person_id).first()
                if orphan and not (orphan.primary_email or "").strip():
                    try:
                        orphan.delete()
                    except Exception:
                        logger.exception(
                            "Failed deleting orphan provisional person %s",
                            person_id,
                        )

        clear_lead_needs_email(survivor)
        logger.info(
            "Merged provisional OCR lead %s into existing lead %s after email %s",
            provisional_id,
            survivor.id,
            email,
        )
        return survivor
