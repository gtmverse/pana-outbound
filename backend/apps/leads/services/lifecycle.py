"""Pana lifecycle stage transitions (forward-only for automation)."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone

from apps.leads.lifecycle_choices import (
    PANA_LIFECYCLE_CONTACT,
    PANA_LIFECYCLE_CUSTOMER,
    PANA_LIFECYCLE_DEMO_BOOKED,
    PANA_LIFECYCLE_LEAD,
    PANA_LIFECYCLE_OPPORTUNITY,
    PANA_LIFECYCLE_ORDER,
    PANA_LIFECYCLE_PIPELINE,
    normalize_pana_lifecycle_stage,
)
from apps.leads.models.workspace_contact import WorkspaceContact
from apps.leads.services.workspace_contact import get_or_create_workspace_contact


def stage_rank(stage: str | None) -> int:
    return PANA_LIFECYCLE_ORDER.get(normalize_pana_lifecycle_stage(stage), 0)


def can_auto_promote(current: str | None, target: str) -> bool:
    """Automation may only move forward (or stay)."""
    return stage_rank(target) >= stage_rank(current)


def set_if_empty(contact: WorkspaceContact, field: str, value) -> bool:
    """Write value only when the field is currently empty/null. Returns True if set."""
    if value in (None, ""):
        return False
    current = getattr(contact, field, None)
    if current not in (None, ""):
        return False
    setattr(contact, field, value)
    return True


@transaction.atomic
def promote_pana_lifecycle(
    contact: WorkspaceContact,
    target_stage: str,
    *,
    source: str = "system",
    allow_downgrade: bool = False,
    extra_fields: dict | None = None,
) -> WorkspaceContact:
    """
    Update pana_lifecycle_stage.

    - Automation (allow_downgrade=False): forward-only.
    - Manual (allow_downgrade=True): either direction.
    - Date/money fields in extra_fields use fill-when-empty.
    """
    target = normalize_pana_lifecycle_stage(target_stage)
    if target not in PANA_LIFECYCLE_ORDER:
        return contact

    update_fields: list[str] = []
    if allow_downgrade or can_auto_promote(contact.pana_lifecycle_stage, target):
        if contact.pana_lifecycle_stage != target:
            contact.pana_lifecycle_stage = target
            update_fields.append("pana_lifecycle_stage")

    if extra_fields:
        for field, value in extra_fields.items():
            if hasattr(contact, field) and set_if_empty(contact, field, value):
                update_fields.append(field)

    if update_fields:
        contact.lifecycle_updated_source = source
        contact.lifecycle_updated_at = timezone.now()
        update_fields.extend(["lifecycle_updated_source", "lifecycle_updated_at", "updated_at"])
        contact.save(update_fields=list(dict.fromkeys(update_fields)))

    return contact


def sync_crm_lifecycle_stage(contact: WorkspaceContact, crm_stage: str | None) -> WorkspaceContact:
    """CRM mirror only — never changes pana_lifecycle_stage."""
    value = (crm_stage or "").strip()
    if contact.crm_lifecycle_stage == value:
        return contact
    contact.crm_lifecycle_stage = value
    contact.save(update_fields=["crm_lifecycle_stage", "updated_at"])
    return contact


def apply_closed_won_from_crm(
    contact: WorkspaceContact,
    *,
    closed_revenue=None,
    closed_won_date=None,
) -> WorkspaceContact:
    """Closed Won from CRM may promote Pana stage to Customer; fill empty money/dates."""
    extras = {}
    if closed_revenue is not None:
        extras["closed_revenue"] = closed_revenue
    if closed_won_date is not None:
        extras["closed_won_date"] = closed_won_date
    extras["deal_outcome"] = "won"
    return promote_pana_lifecycle(
        contact,
        PANA_LIFECYCLE_CUSTOMER,
        source="crm",
        allow_downgrade=False,
        extra_fields=extras,
    )


def promote_from_lead(lead, *, source: str = "event") -> WorkspaceContact | None:
    """
    After an event lead is created/updated, ensure contact exists and promote to Lead
    when the capture is a qualifying event interaction.
    """
    if not lead or not lead.workspace_id or not lead.person_id:
        return None

    from apps.leads.attribution_choices import QUALIFYING_LEAD_SOURCES

    contact, _ = get_or_create_workspace_contact(
        workspace_id=lead.workspace_id,
        person=lead.person,
        lead_source=lead.source,
        owner=getattr(lead, "assigned_to", None),
    )

    source_key = (lead.source or "").strip().lower()
    qualifies = source_key in QUALIFYING_LEAD_SOURCES and (
        bool(lead.event_id)
        or source_key in {"ocr", "business_card", "qr", "form", "demo_booking", "calendly", "google_meet"}
    )
    # Pre-event signals, nearby ICP prospects and bare CRM sync stay at Contact.
    if source_key in {"pre_event_signal", "nearby_icp", "crm", "hubspot", "salesforce", "pipedrive"} and not lead.event_id:
        qualifies = False
    if source_key == "csv" and not lead.event_id:
        qualifies = False

    if qualifies:
        promote_pana_lifecycle(contact, PANA_LIFECYCLE_LEAD, source=source)

    return contact


def promote_demo_booked(lead_or_contact, *, booked_at=None, source: str = "demo") -> WorkspaceContact | None:
    """Promote to Demo Booked; set demo_booked_date when empty."""
    contact = _resolve_contact(lead_or_contact)
    if not contact:
        return None
    return promote_pana_lifecycle(
        contact,
        PANA_LIFECYCLE_DEMO_BOOKED,
        source=source,
        extra_fields={"demo_booked_date": booked_at or timezone.now()},
    )


def promote_opportunity(
    lead_or_contact,
    *,
    deal_created_at=None,
    pipeline_value=None,
    deal_stage: str | None = None,
    source: str = "crm",
) -> WorkspaceContact | None:
    contact = _resolve_contact(lead_or_contact)
    if not contact:
        return None
    extras = {
        "deal_created_date": deal_created_at or timezone.now(),
        "deal_outcome": "open",
    }
    if pipeline_value is not None:
        extras["pipeline_value"] = pipeline_value
    if deal_stage:
        extras["deal_stage"] = deal_stage
    return promote_pana_lifecycle(
        contact,
        PANA_LIFECYCLE_OPPORTUNITY,
        source=source,
        extra_fields=extras,
    )


# Backward-compatible alias.
promote_pipeline = promote_opportunity


def stamp_demo_attended(
    lead_or_contact,
    *,
    attended_at=None,
    source: str = "demo",
) -> WorkspaceContact | None:
    """Fill demo_attended_date when empty; does not change lifecycle stage."""
    contact = _resolve_contact(lead_or_contact)
    if not contact:
        return None
    stamped = attended_at or timezone.now()
    if not set_if_empty(contact, "demo_attended_date", stamped):
        return contact
    contact.lifecycle_updated_source = source
    contact.lifecycle_updated_at = timezone.now()
    contact.save(
        update_fields=[
            "demo_attended_date",
            "lifecycle_updated_source",
            "lifecycle_updated_at",
            "updated_at",
        ]
    )
    return contact


def sync_crm_snapshot(
    lead_or_contact,
    *,
    crm_lifecycle_stage: str | None = None,
    meeting_booked_at=None,
    meeting_attended_at=None,
    deal_outcome: str = "",
    deal_created_at=None,
    deal_stage: str = "",
    deal_amount=None,
    closed_won_amount=None,
    closed_won_at=None,
) -> WorkspaceContact | None:
    """
    Mirror a CRM's lifecycle, meeting and deal state onto the workspace contact.

    The deal fields are CRM-owned, so they are overwritten on every sync rather
    than filled once - a deal that moves stage in the CRM moves here too. They
    are only touched when the CRM has a deal (deal_outcome set), so a contact
    with no deals never loses values another source wrote.

    The Pana lifecycle only ever moves forward: a meeting promotes to Demo
    Booked, a deal to Opportunity and a win to Customer.
    """
    contact = _resolve_contact(lead_or_contact)
    if not contact:
        return None

    if crm_lifecycle_stage is not None:
        sync_crm_lifecycle_stage(contact, crm_lifecycle_stage)

    if deal_outcome:
        mirrored = {
            "deal_outcome": deal_outcome,
            "deal_stage": (deal_stage or "")[:100],
            "pipeline_value": deal_amount,
        }
        if deal_created_at is not None:
            mirrored["deal_created_date"] = deal_created_at
        if deal_outcome == "won":
            mirrored["closed_revenue"] = closed_won_amount
            if closed_won_at is not None:
                mirrored["closed_won_date"] = closed_won_at
        update_fields = [
            field for field, value in mirrored.items() if getattr(contact, field) != value
        ]
        if update_fields:
            for field in update_fields:
                setattr(contact, field, mirrored[field])
            contact.lifecycle_updated_source = "crm"
            contact.lifecycle_updated_at = timezone.now()
            contact.save(
                update_fields=[
                    *update_fields,
                    "lifecycle_updated_source",
                    "lifecycle_updated_at",
                    "updated_at",
                ]
            )

    if meeting_booked_at is not None:
        promote_demo_booked(contact, booked_at=meeting_booked_at, source="crm")
    if meeting_attended_at is not None:
        stamp_demo_attended(contact, attended_at=meeting_attended_at, source="crm")

    if deal_outcome == "won":
        apply_closed_won_from_crm(
            contact,
            closed_revenue=closed_won_amount,
            closed_won_date=closed_won_at,
        )
    elif deal_outcome:
        promote_opportunity(contact, deal_created_at=deal_created_at, source="crm")

    return contact


def _resolve_contact(lead_or_contact) -> WorkspaceContact | None:
    if isinstance(lead_or_contact, WorkspaceContact):
        return lead_or_contact
    obj = lead_or_contact
    if obj is None:
        return None

    # DemoBooking: prefer linked lead, else person + workspace.
    lead = getattr(obj, "lead", None) if hasattr(obj, "lead_id") else obj
    if lead is not None and getattr(lead, "workspace_id", None) and getattr(lead, "person_id", None):
        contact, _ = get_or_create_workspace_contact(
            workspace_id=lead.workspace_id,
            person=lead.person,
            lead_source=getattr(lead, "source", None),
            owner=getattr(lead, "assigned_to", None),
        )
        return contact

    if getattr(obj, "workspace_id", None) and getattr(obj, "person_id", None):
        contact, _ = get_or_create_workspace_contact(
            workspace_id=obj.workspace_id,
            person=obj.person,
            lead_source=getattr(obj, "source", None),
            owner=getattr(obj, "assigned_to", None),
        )
        return contact
    return None


# Re-export stage constants for callers
__all__ = [
    "PANA_LIFECYCLE_CONTACT",
    "PANA_LIFECYCLE_LEAD",
    "PANA_LIFECYCLE_DEMO_BOOKED",
    "PANA_LIFECYCLE_OPPORTUNITY",
    "PANA_LIFECYCLE_PIPELINE",
    "PANA_LIFECYCLE_CUSTOMER",
    "promote_pana_lifecycle",
    "sync_crm_lifecycle_stage",
    "apply_closed_won_from_crm",
    "promote_from_lead",
    "promote_demo_booked",
    "promote_opportunity",
    "promote_pipeline",
    "stamp_demo_attended",
    "sync_crm_snapshot",
    "set_if_empty",
    "can_auto_promote",
    "stage_rank",
    "normalize_pana_lifecycle_stage",
]
