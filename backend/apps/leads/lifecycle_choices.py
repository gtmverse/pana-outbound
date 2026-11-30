"""Pana contact lifecycle stages and related choice constants."""

PANA_LIFECYCLE_CONTACT = "contact"
PANA_LIFECYCLE_LEAD = "lead"
PANA_LIFECYCLE_DEMO_BOOKED = "demo_booked"
PANA_LIFECYCLE_OPPORTUNITY = "opportunity"
PANA_LIFECYCLE_CUSTOMER = "customer"

# Legacy slug — still accepted on write and normalized to opportunity.
PANA_LIFECYCLE_PIPELINE = PANA_LIFECYCLE_OPPORTUNITY

PANA_LIFECYCLE_STAGE_CHOICES = [
    (PANA_LIFECYCLE_CONTACT, "Contact"),
    (PANA_LIFECYCLE_LEAD, "Lead"),
    (PANA_LIFECYCLE_DEMO_BOOKED, "Demo Booked"),
    (PANA_LIFECYCLE_OPPORTUNITY, "Opportunity"),
    (PANA_LIFECYCLE_CUSTOMER, "Customer"),
]

# Ordered for forward-only automation comparisons.
PANA_LIFECYCLE_ORDER = {
    PANA_LIFECYCLE_CONTACT: 0,
    PANA_LIFECYCLE_LEAD: 1,
    PANA_LIFECYCLE_DEMO_BOOKED: 2,
    PANA_LIFECYCLE_OPPORTUNITY: 3,
    PANA_LIFECYCLE_CUSTOMER: 4,
}

# Incoming aliases → canonical stage slug.
PANA_LIFECYCLE_ALIASES = {
    "pipeline": PANA_LIFECYCLE_OPPORTUNITY,
}


def normalize_pana_lifecycle_stage(stage: str | None) -> str:
    """Return canonical lifecycle slug (empty string if blank)."""
    key = (stage or "").strip().lower()
    if not key:
        return ""
    return PANA_LIFECYCLE_ALIASES.get(key, key)

CONTACT_ORIGIN_CHOICES = [
    ("pana", "Pana"),
    ("hubspot", "HubSpot"),
    ("salesforce", "Salesforce"),
    ("pipedrive", "Pipedrive"),
    ("zoho", "Zoho CRM"),
    ("csv", "CSV Import"),
    ("api", "API"),
    ("manual", "Manual"),
]

ACQUISITION_SOURCE_CHOICES = [
    ("crm_sync", "CRM Sync"),
    ("csv_import", "CSV Import"),
    ("api", "API"),
    ("manual", "Manual"),
    ("event_capture", "Event Capture"),
    ("form", "Form"),
    ("pre_event_signal", "Pre-Event Signal"),
    ("demo_booking", "Demo Booking"),
]

DEAL_OUTCOME_CHOICES = [
    ("", "—"),
    ("open", "Open"),
    ("won", "Won"),
    ("lost", "Lost"),
]

LIFECYCLE_UPDATE_SOURCE_CHOICES = [
    ("system", "System"),
    ("manual", "Manual"),
    ("crm", "CRM"),
    ("event", "Event"),
    ("demo", "Demo"),
]
