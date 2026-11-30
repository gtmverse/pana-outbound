"""Public /lp/{template-id} preview payload (no event required)."""

from __future__ import annotations

import copy
from datetime import date, timedelta
from typing import Any

from apps.landing_pages.models import LandingPage, LandingPageStatus


def build_public_landing_template_payload(landing_page: LandingPage) -> dict[str, Any] | None:
    """Safe public payload for a published workspace landing template."""
    if landing_page.status != LandingPageStatus.PUBLISHED:
        return None

    schema = (
        copy.deepcopy(landing_page.schema)
        if isinstance(landing_page.schema, dict)
        else {}
    )
    if not schema.get("sections"):
        return None

    workspace = landing_page.workspace
    branding = schema.get("branding") if isinstance(schema.get("branding"), dict) else {}
    site_title = str(branding.get("site_title") or "").strip() or landing_page.name

    logo_url = None
    if workspace and getattr(workspace, "logo", None):
        logo_url = getattr(workspace.logo, "preview_url", None)

    event_type_name = "Featured event"
    sample_start = date.today() + timedelta(days=30)

    return {
        "id": str(landing_page.id),
        "name": site_title,
        "description": (landing_page.description or "").strip()
        or "Join us for an unforgettable experience.",
        "cover_image": "",
        "start_date": sample_start.isoformat(),
        "end_date": sample_start.isoformat(),
        "start_time": "14:00:00",
        "end_time": "15:00:00",
        "timezone": "UTC",
        "venue_name": "Main Stage",
        "address": "123 Event Avenue",
        "city": "San Francisco",
        "state": "CA",
        "country": "US",
        "map_link": "",
        "event_type_name": event_type_name,
        "company_name": getattr(workspace, "name", None) or "",
        "company_logo_url": logo_url,
        "landing_enabled": True,
        "landing_welcome_message": "",
        "landing_show_attendee_list": True,
        "landing_show_view_count": False,
        "landing_page_view_count": 0,
        "landing_document": schema,
        "share_utm": schema.get("share_utm") if isinstance(schema.get("share_utm"), dict) else {},
        "registration_form": None,
        "attendees_preview": [],
        "registration_submission_count": 0,
        "is_template_preview": True,
        "template_name": landing_page.name,
    }
