"""
Lead Source List API.

Returns source name data with label and value.

Endpoints:
- GET /api/v1/leads/sources/
- GET /api/v1/lead-sources/
- GET /api/v1/<workspace_id>/leads/sources/
- GET /api/v1/<workspace_id>/lead-sources/
"""

from __future__ import annotations

from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView


# Canonical lead sources with label and value
LEAD_SOURCES = [
    {"label": "Demo Booking", "value": "demo_booking"},
    {"label": "Google Meet", "value": "google_meet"},
    {"label": "Manual Entry", "value": "manual"},
    {"label": "Form", "value": "form"},
    {"label": "QR Scan", "value": "qr"},
    {"label": "Badge", "value": "ocr"},
    {"label": "Business Card", "value": "business_card"},
    {"label": "CSV Import", "value": "csv"},
    {"label": "Calendly", "value": "calendly"},
    {"label": "CRM Sync", "value": "crm"},
    {"label": "HubSpot", "value": "hubspot"},
    {"label": "Salesforce", "value": "salesforce"},
    {"label": "Pipedrive", "value": "pipedrive"},
    {"label": "Zoho CRM", "value": "zoho-crm"},
    {"label": "Attio", "value": "attio"},
    {"label": "Microsoft Dynamics 365", "value": "microsoft-dynamics-365"},
    {"label": "Pre-Event Signal", "value": "pre_event_signal"},
    {"label": "Nearby ICP", "value": "nearby_icp"},
    {"label": "Knowlarity Call", "value": "knowlarity"},
]


class LeadSourceListView(APIView):
    """
    Returns source name data with label and value.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, *args, **kwargs):
        return Response(LEAD_SOURCES)
