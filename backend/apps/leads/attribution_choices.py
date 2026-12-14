"""Lead attribution / source choice constants."""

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

# Lead.source values that count as a qualifying interaction → Pana Lead.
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

# Map Lead.source → default first/latest activity source label.
LEAD_SOURCE_TO_ACTIVITY_SOURCE = {
    "apollo": "prospecting",
    "autopilot": "prospecting",
    "manual": "manual_entry",
    "csv": "imported_list",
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
