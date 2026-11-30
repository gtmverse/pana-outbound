"""Event Lead attribution / source choice constants."""

EVENT_LEAD_SOURCE_CHOICES = [
    ("existing_crm_contact", "Existing CRM Contact"),
    ("registration_form", "Registration Form"),
    ("badge_scan", "Badge Scan"),
    ("business_card", "Business Card"),
    ("imported_attendee", "Imported Attendee"),
    ("manual_entry", "Manual Entry"),
    ("api", "API"),
    ("demo_request", "Demo Request"),
    ("meeting", "Meeting"),
    ("pre_event_signal", "Pre-Event Signal"),
    ("other", "Other"),
    ("conversations", "Conversations"),
]

CAPTURE_METHOD_CHOICES = [
    ("badge_scan", "Badge Scan"),
    ("business_card_scan", "Business Card Scan"),
    ("qr_code", "QR Code"),
    ("embedded_form", "Embedded Form"),
    ("website_form", "Website Form"),
    ("manual_entry", "Manual Entry"),   
    ("csv_upload", "CSV Upload"),
    ("crm_sync", "CRM Sync"),
    ("api", "API"),
    ("other", "Other"),
]

SOURCE_CHANNEL_CHOICES = [
    ("event", "Event"),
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
        "qr",
        "ocr",
        "business_card",
        "form",
        "manual",
        "csv",
        "demo_booking",
        "calendly",
        "google_meet",
        "conversation",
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
        "pre_event_signal",
        "nearby_icp",
    }
)

# Map Lead.source → Event Lead Source (set once on create).
LEAD_SOURCE_TO_EVENT_LEAD_SOURCE = {
    "qr": "badge_scan",
    "ocr": "badge_scan",
    "business_card": "business_card",
    "form": "registration_form",
    "manual": "manual_entry",
    "csv": "imported_attendee",
    "crm": "existing_crm_contact",
    "hubspot": "existing_crm_contact",
    "salesforce": "existing_crm_contact",
    "pipedrive": "existing_crm_contact",
    "demo_booking": "demo_request",
    "calendly": "meeting",
    "google_meet": "meeting",
    "pre_event_signal": "pre_event_signal",
    "nearby_icp": "other",
    "knowlarity": "other",
    "conversation": "conversations",
}

LEAD_SOURCE_TO_CAPTURE_METHOD = {
    "qr": "qr_code",
    "ocr": "badge_scan",
    "business_card": "business_card_scan",
    "form": "embedded_form",
    "manual": "manual_entry",
    "csv": "csv_upload",
    "crm": "crm_sync",
    "hubspot": "crm_sync",
    "salesforce": "crm_sync",
    "pipedrive": "crm_sync",
    "demo_booking": "manual_entry",
    "calendly": "website_form",
    "google_meet": "other",
    "pre_event_signal": "other",
    "nearby_icp": "other",
    "knowlarity": "other",
    "conversation": "other",
}
