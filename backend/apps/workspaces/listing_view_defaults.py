"""
Built-in listing table view IDs and labels (saved views use arbitrary ids).

Keep in sync with:
- frontend/lib/leads-table-views.js (DEFAULT_LEADS_VIEW_*)
- frontend/lib/demo-bookings-table-views.js (DEFAULT_DEMO_BOOKINGS_VIEW_*)
"""

DEFAULT_LEADS_LISTING_VIEW_ID = "__default__"
DEFAULT_LEADS_LISTING_VIEW_LABEL = "All Leads"

DEFAULT_DEMO_BOOKINGS_LISTING_VIEW_ID = "__default__"
DEFAULT_DEMO_BOOKINGS_LISTING_VIEW_LABEL = "All View"


def listing_view_defaults_payload():
    """Return JSON-serializable metadata for API clients (toolbar labels, etc.)."""
    return {
        "leads": {
            "view_id": DEFAULT_LEADS_LISTING_VIEW_ID,
            "label": DEFAULT_LEADS_LISTING_VIEW_LABEL,
        },
        "demo_bookings": {
            "view_id": DEFAULT_DEMO_BOOKINGS_LISTING_VIEW_ID,
            "label": DEFAULT_DEMO_BOOKINGS_LISTING_VIEW_LABEL,
        },
    }
