"""Write contact activity rows for captures and later syncs."""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

# Fields a person can see on the contact. Sync logs only include these when
# the stored value actually changes, so a blank CRM payload is not recorded
# as clearing phone or notes.
TRACKED_FIELDS = (
    "first_name",
    "last_name",
    "display_name",
    "email",
    "phone",
    "company",
    "job_title",
    "city",
    "country",
    "website",
    "linkedin_url",
    "notes",
    "status",
    "event_name",
)


def _text(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def snapshot_lead_fields(lead) -> dict[str, str]:
    return {field: _text(getattr(lead, field, None)) for field in TRACKED_FIELDS}


def diff_lead_snapshots(before: dict, lead) -> dict:
    changes = {}
    for field in TRACKED_FIELDS:
        old = before.get(field, "")
        new = _text(getattr(lead, field, None))
        if old != new:
            changes[field] = {"old": old or None, "new": new or None}
    return changes


def normalize_activity_changes(changes) -> dict:
    """Shape every change as {old, new} so the activity sheet can render it."""
    if not isinstance(changes, dict):
        return {}
    normalized = {}
    for key, value in changes.items():
        if isinstance(value, dict) and ("old" in value or "new" in value):
            normalized[str(key)] = {"old": value.get("old"), "new": value.get("new")}
        else:
            normalized[str(key)] = {"old": None, "new": value}
    return normalized


def log_lead_activity(*, lead, action: str, details: str, user=None, changes=None) -> None:
    if lead is None:
        return
    try:
        from apps.leads.models.activity import LeadActivity

        actor = user if getattr(user, "pk", None) else None
        LeadActivity.objects.create(
            lead=lead,
            user=actor,
            action=action,
            details=(details or "")[:2000],
            changes=changes or {},
        )
    except Exception:
        logger.exception(
            "Failed to log lead activity lead=%s action=%s",
            getattr(lead, "id", None),
            action,
        )


def log_lead_created(lead, *, user=None, via: str) -> None:
    label = (via or "capture").strip() or "capture"
    if label.lower() == "ocr":
        label = "scanning event badge"
    log_lead_activity(
        lead=lead,
        action="lead_created",
        details=f"Lead created via {label}",
        user=user,
    )


def log_contact_sync(lead, *, user, source_label: str, before: dict, force: bool = False) -> None:
    """Record a Calendly or CRM sync. Unchanged fields are left out of the diff."""
    changes = diff_lead_snapshots(before, lead)
    if not changes and not force:
        return
    label = (source_label or "sync").strip() or "sync"
    log_lead_activity(
        lead=lead,
        action="lead_updated",
        details=f"Synced from {label}",
        user=user,
        changes=changes,
    )
