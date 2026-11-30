"""Event Lead first-touch / latest-touch attribution helpers."""

from __future__ import annotations

from django.utils import timezone

from apps.leads.attribution_choices import (
    LEAD_SOURCE_TO_CAPTURE_METHOD,
    LEAD_SOURCE_TO_EVENT_LEAD_SOURCE,
    SYSTEM_LEAD_SOURCES,
)
from apps.leads.models.lead import Lead


def map_event_lead_source(lead_source: str | None) -> str:
    key = (lead_source or "").strip().lower()
    return LEAD_SOURCE_TO_EVENT_LEAD_SOURCE.get(key, "other")


def map_capture_method(lead_source: str | None) -> str:
    key = (lead_source or "").strip().lower()
    return LEAD_SOURCE_TO_CAPTURE_METHOD.get(key, "other")


def compute_event_phase(event, at=None) -> str:
    """Return pre_event | during_event | post_event from event dates."""
    if not event:
        return ""
    now = at or timezone.now()
    today = now.date() if hasattr(now, "date") else now
    start = getattr(event, "start_date", None)
    end = getattr(event, "end_date", None) or start
    if not start:
        return ""
    if today < start:
        return "pre_event"
    if end and today > end:
        return "post_event"
    return "during_event"


def _set_if_empty(lead: Lead, field: str, value) -> bool:
    if value in (None, ""):
        return False
    current = getattr(lead, field, None)
    if current not in (None, ""):
        return False
    setattr(lead, field, value)
    return True


def apply_first_touch_on_create(
    lead: Lead,
    *,
    activity_source: str = "",
    source_channel: str = "",
    source_medium: str = "",
    source_platform: str = "Pana",
    campaign: str = "",
    utm: dict | None = None,
    touched_at=None,
) -> list[str]:
    """
    Set Event Lead Source + first-touch fields once.
    Returns list of fields changed (for save update_fields).
    """
    now = touched_at or timezone.now()
    changed: list[str] = []

    event_source = map_event_lead_source(lead.source)
    capture_method = map_capture_method(lead.source)
    phase = compute_event_phase(getattr(lead, "event", None), at=now)
    if not source_channel and lead.event_id:
        source_channel = "event"
    if not source_channel and (lead.source or "") in {
        "crm",
        "hubspot",
        "salesforce",
        "pipedrive",
    }:
        source_channel = "crm"

    for field, value in (
        ("event_lead_source", event_source),
        ("first_capture_method", capture_method),
        ("first_activity_source", activity_source or event_source),
        ("first_source_channel", source_channel),
        ("first_source_medium", source_medium or capture_method),
        ("first_source_platform", source_platform),
        ("first_campaign", campaign or (lead.event_name or "")),
        ("first_event_phase", phase),
        ("first_touch_at", now),
    ):
        if _set_if_empty(lead, field, value):
            changed.append(field)

    utm = utm or {}
    for key in (
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_content",
        "utm_term",
        "referrer_url",
        "landing_page_url",
    ):
        if key in utm and _set_if_empty(lead, key, utm.get(key) or ""):
            changed.append(key)

    # Seed latest-touch from first-touch for engagement creates.
    if is_engagement_source(lead.source):
        latest_changed = apply_latest_touch(
            lead,
            event_source=event_source,
            capture_method=capture_method,
            activity_source=activity_source or event_source,
            source_channel=source_channel,
            source_medium=source_medium or capture_method,
            source_platform=source_platform,
            campaign=campaign or (lead.event_name or ""),
            event_phase=phase,
            touched_at=now,
        )
        changed.extend(latest_changed)

    return list(dict.fromkeys(changed))


def is_engagement_source(lead_source: str | None) -> bool:
    key = (lead_source or "").strip().lower()
    if not key:
        return False
    return key not in SYSTEM_LEAD_SOURCES


def apply_latest_touch(
    lead: Lead,
    *,
    event_source: str = "",
    capture_method: str = "",
    activity_source: str = "",
    source_channel: str = "",
    source_medium: str = "",
    source_platform: str = "",
    campaign: str = "",
    event_phase: str = "",
    touched_at=None,
) -> list[str]:
    """Overwrite latest-touch fields (caller must ensure engagement activity)."""
    now = touched_at or timezone.now()
    mapping = {
        "latest_event_source": event_source or map_event_lead_source(lead.source),
        "latest_capture_method": capture_method or map_capture_method(lead.source),
        "latest_activity_source": activity_source,
        "latest_source_channel": source_channel,
        "latest_source_medium": source_medium,
        "latest_source_platform": source_platform,
        "latest_campaign": campaign,
        "latest_event_phase": event_phase
        or compute_event_phase(getattr(lead, "event", None), at=now),
        "latest_touch_at": now,
    }
    changed: list[str] = []
    for field, value in mapping.items():
        if value in (None, ""):
            continue
        setattr(lead, field, value)
        changed.append(field)
    return changed


def apply_attribution_and_save(lead: Lead, *, created: bool = True, **kwargs) -> Lead:
    """Convenience: apply first-touch on create and save changed fields."""
    if not created:
        return lead
    changed = apply_first_touch_on_create(lead, **kwargs)
    if changed:
        lead.save(update_fields=changed + ["updated_at"])
    return lead
