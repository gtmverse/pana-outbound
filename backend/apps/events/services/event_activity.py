from __future__ import annotations

from datetime import date, datetime, time
from typing import Any

EVENT_FIELD_LABELS: dict[str, str] = {
    "category": "category",
    "event_type": "event type",
    "event_subtype": "sub type",
    "team": "sub-team",
    "venue_name": "venue",
    "expected_leads": "expected leads",
    "event_goals": "objectives & key results",
    "budget_amount": "budget",
    "cover_image": "cover image",
    "map_link": "map link",
    "start_date": "start date",
    "end_date": "end date",
    "start_time": "start time",
    "end_time": "end time",
}


def user_display_name(user) -> str | None:
    if not user:
        return None
    for attr in ("name", "get_full_name", "email"):
        val = getattr(user, attr, None)
        if callable(val):
            val = val()
        if val:
            return str(val).strip()
    return None


def user_avatar_url(user) -> str | None:
    if not user:
        return None
    metadata = getattr(user, "metadata", None) or {}
    for key in ("profile_picture", "google_picture"):
        url = metadata.get(key)
        if url:
            return str(url).strip()
    return None


def serialize_activity_actor(user) -> dict[str, str | None]:
    if not user:
        return {
            "name": None,
            "email": None,
            "avatar_url": None,
        }
    email = getattr(user, "email", None)
    return {
        "name": user_display_name(user),
        "email": str(email).strip() if email else None,
        "avatar_url": user_avatar_url(user),
    }


def normalize_event_field_value(value: Any) -> Any:
    """Convert model/field values to JSON-safe activity-log payloads."""
    if value is None or value == "":
        return None

    if hasattr(value, "pk"):
        obj = value
        label = getattr(obj, "name", None)
        if not label:
            label = str(obj)
        return {"id": str(obj.pk), "label": str(label)}

    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, time):
        return value.isoformat()

    if isinstance(value, (str, int, float, bool)):
        return value

    if isinstance(value, list):
        return [normalize_event_field_value(item) for item in value]

    if isinstance(value, dict):
        return {
            str(key): normalize_event_field_value(item)
            for key, item in value.items()
        }

    return str(value)


def _field_values_equal(old: Any, new: Any) -> bool:
    old_norm = normalize_event_field_value(old)
    new_norm = normalize_event_field_value(new)

    if old_norm is None and new_norm is None:
        return True

    if isinstance(old_norm, dict) and isinstance(new_norm, dict):
        if "id" in old_norm or "id" in new_norm:
            return str(old_norm.get("id") or "") == str(new_norm.get("id") or "")

    return old_norm == new_norm


def build_event_update_changes(instance, validated_data: dict) -> dict[str, dict]:
    changes: dict[str, dict] = {}

    for field, new_value in validated_data.items():
        try:
            old_raw = getattr(instance, field)
        except AttributeError:
            old_raw = None

        if _field_values_equal(old_raw, new_value):
            continue

        changes[field] = {
            "old": normalize_event_field_value(old_raw),
            "new": normalize_event_field_value(new_value),
        }

    return changes


def format_event_update_details(changes: dict[str, dict], *, event_name: str) -> str:
    if not changes:
        return f'Event "{event_name}" was updated'

    labels = [
        EVENT_FIELD_LABELS.get(field, field.replace("_", " "))
        for field in changes
    ]
    return f'Updated {", ".join(labels)}'


def log_event_activity(
    event,
    *,
    user=None,
    action: str,
    details: str = "",
    changes: dict[str, Any] | None = None,
) -> None:
    from apps.events.models.event_activity import EventActivity

    safe_changes = changes or {}
    if safe_changes:
        safe_changes = {
            field: {
                "old": normalize_event_field_value(entry.get("old")),
                "new": normalize_event_field_value(entry.get("new")),
            }
            for field, entry in safe_changes.items()
        }

    try:
        EventActivity.objects.create(
            event=event,
            user=user,
            action=action,
            details=details or "",
            changes=safe_changes,
        )
    except Exception:
        pass
