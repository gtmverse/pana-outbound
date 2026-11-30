"""Ensure and update workspace-scoped contact profiles."""

from __future__ import annotations

from apps.leads.lifecycle_choices import (
    ACQUISITION_SOURCE_CHOICES,
    CONTACT_ORIGIN_CHOICES,
    PANA_LIFECYCLE_CONTACT,
)
from apps.leads.models.workspace_contact import WorkspaceContact

_ORIGIN_BY_LEAD_SOURCE = {
    "hubspot": "hubspot",
    "salesforce": "salesforce",
    "pipedrive": "pipedrive",
    "crm": "hubspot",
    "csv": "csv",
    "manual": "manual",
    "form": "pana",
    "qr": "pana",
    "ocr": "pana",
    "business_card": "pana",
    "demo_booking": "pana",
    "calendly": "pana",
    "google_meet": "pana",
    "pre_event_signal": "pana",
    "nearby_icp": "pana",
    "knowlarity": "pana",
}

_ACQUISITION_BY_LEAD_SOURCE = {
    "hubspot": "crm_sync",
    "salesforce": "crm_sync",
    "pipedrive": "crm_sync",
    "crm": "crm_sync",
    "csv": "csv_import",
    "manual": "manual",
    "form": "form",
    "qr": "event_capture",
    "ocr": "event_capture",
    "business_card": "event_capture",
    "demo_booking": "demo_booking",
    "calendly": "demo_booking",
    "google_meet": "demo_booking",
    "pre_event_signal": "pre_event_signal",
    # Found while prospecting for an event, like pre-event signals.
    "nearby_icp": "pre_event_signal",
    "knowlarity": "manual",
}

_VALID_ORIGINS = {c[0] for c in CONTACT_ORIGIN_CHOICES}
_VALID_ACQUISITION = {c[0] for c in ACQUISITION_SOURCE_CHOICES}


def origin_from_lead_source(source: str | None) -> str:
    mapped = _ORIGIN_BY_LEAD_SOURCE.get((source or "").strip().lower(), "pana")
    return mapped if mapped in _VALID_ORIGINS else "pana"


def acquisition_from_lead_source(source: str | None) -> str:
    mapped = _ACQUISITION_BY_LEAD_SOURCE.get((source or "").strip().lower(), "manual")
    return mapped if mapped in _VALID_ACQUISITION else "manual"


def get_or_create_workspace_contact(
    *,
    workspace_id,
    person,
    lead_source: str | None = None,
    contact_origin: str | None = None,
    acquisition_source: str | None = None,
    owner=None,
) -> tuple[WorkspaceContact, bool]:
    """
    Get or create the workspace contact for a person.

    contact_origin and acquisition_source are set only on create (immutable).
    """
    defaults = {
        "pana_lifecycle_stage": PANA_LIFECYCLE_CONTACT,
        "contact_origin": contact_origin
        or origin_from_lead_source(lead_source),
        "acquisition_source": acquisition_source
        or acquisition_from_lead_source(lead_source),
    }
    if owner is not None:
        defaults["owner"] = owner

    contact, created = WorkspaceContact.objects.get_or_create(
        workspace_id=workspace_id,
        person=person,
        defaults=defaults,
    )
    return contact, created
