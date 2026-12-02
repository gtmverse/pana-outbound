"""Lead attribution / source choice constants."""

EVENT_LEAD_SOURCE_CHOICES = [
    ("existing_crm_contact", "Existing CRM Contact"),
    ("prospecting", "Prospecting"),
    ("imported_attendee", "Imported List"),
    ("manual_entry", "Manual Entry"),
    ("api", "API"),
    ("demo_request", "Demo Request"),
    ("meeting", "Meeting"),
    ("other", "Other"),
]

CAPTURE_METHOD_CHOICES = [
    ("apollo", "Apollo"),
    ("website_form", "Website Form"),
    ("manual_entry", "Manual Entry"),   
    ("csv_upload", "CSV Upload"),
    ("crm_sync", "CRM Sync"),
    ("api", "API"),
    ("other", "Other"),
]

SOURCE_CHANNEL_CHOICES = [
    ("organic_search", "Organic Search"),
    ("paid_search", "Paid Search"),
    ("organic_social", "Organic Social"),
    ("paid_social", "Paid Social"),
    ("email", "Email"),
    ("outbound", "Outbound"),
    ("referral", "Referral"),
    ("direct", "Direct"),
    ("crm", "CRM"),
    ("other", "Other"),
]

EVENT_PHASE_CHOICES = [
    ("pre_event", "Pre-Event"),
    ("during_event", "During Event"),
    ("post_event", "Post-Event"),
]

# Lead.source values that count as a qualifying event interaction → Pana Lead.
QUALIFYING_LEAD_SOURCES = frozenset(
    {
        "manual",
        "csv",
        "demo_booking",
        "calendly",
        "google_meet",
    }
)

# System / non-engagement sources — do not update latest-touch attribution.
SYSTEM_LEAD_SOURCES = frozenset(
    {
        "crm",
        "hubspot",
        "salesforce",
        "pipedrive",
        "csv",
        "apollo",
        "autopilot",
    }
)

# Map Lead.source → Event Lead Source (set once on create).
LEAD_SOURCE_TO_EVENT_LEAD_SOURCE = {
    "apollo": "prospecting",
    "autopilot": "prospecting",
    "manual": "manual_entry",
    "csv": "imported_attendee",
    "crm": "existing_crm_contact",
    "hubspot": "existing_crm_contact",
    "salesforce": "existing_crm_contact",
    "pipedrive": "existing_crm_contact",
    "demo_booking": "demo_request",
    "calendly": "meeting",
    "google_meet": "meeting",
    "knowlarity": "other",
}

LEAD_SOURCE_TO_CAPTURE_METHOD = {
    "apollo": "apollo",
    "autopilot": "apollo",
    "manual": "manual_entry",
    "csv": "csv_upload",
    "crm": "crm_sync",
    "hubspot": "crm_sync",
    "salesforce": "crm_sync",
    "pipedrive": "crm_sync",
    "demo_booking": "manual_entry",
    "calendly": "website_form",
    "google_meet": "other",
    "knowlarity": "other",
}
