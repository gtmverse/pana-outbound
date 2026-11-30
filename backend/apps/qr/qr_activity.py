"""Activity log helpers for QR code create, update, and revert."""

from __future__ import annotations

import json
from typing import Any

from apps.events.services.event_activity import log_event_activity

QR_FIELD_LABELS = {
    "label": "label",
    "destination": "destination URL",
    "design_config": "QR design",
    "is_enabled": "status",
}


def summarize_design(config: dict | None) -> str:
    if not config or not isinstance(config, dict):
        return "Default style"
    parts = []
    dot = config.get("dotStyle")
    if dot:
        parts.append(str(dot).replace("-", " "))
    level = config.get("correctionLevel")
    if level:
        parts.append(f"correction {level}")
    logo = config.get("logoPreset")
    if logo and logo != "none":
        parts.append(f"logo {logo}")
    if config.get("logoDataUrl"):
        parts.append("custom logo")
    return ", ".join(parts) if parts else "Custom style"


def _values_equal(field: str, old: Any, new: Any) -> bool:
    if field == "design_config":
        try:
            return json.dumps(old or {}, sort_keys=True) == json.dumps(
                new or {}, sort_keys=True
            )
        except (TypeError, ValueError):
            return old == new
    return old == new


def build_qr_update_changes(instance, validated_data: dict) -> dict[str, dict]:
    changes: dict[str, dict] = {}

    for field, new_value in validated_data.items():
        old_raw = getattr(instance, field, None)
        if _values_equal(field, old_raw, new_value):
            continue

        entry: dict[str, Any] = {
            "old": old_raw,
            "new": new_value,
        }
        if field == "design_config":
            entry["old_summary"] = summarize_design(old_raw)
            entry["new_summary"] = summarize_design(new_value)
        elif field == "is_enabled":
            entry["old_summary"] = "Active" if old_raw else "Disabled"
            entry["new_summary"] = "Active" if new_value else "Disabled"

        changes[field] = entry

    return changes


def format_qr_update_details(qr_label: str, changes: dict) -> str:
    if not changes:
        return f'QR code "{qr_label}" was updated'
    labels = [QR_FIELD_LABELS.get(f, f.replace("_", " ")) for f in changes]
    return f'Updated QR "{qr_label}": {", ".join(labels)}'


def log_qr_activity(
    qr_code,
    *,
    user=None,
    action: str,
    details: str = "",
    changes: dict | None = None,
) -> None:
    from apps.qr.models import QRCodeActivity

    safe_changes = changes or {}
    try:
        QRCodeActivity.objects.create(
            qr_code=qr_code,
            user=user,
            action=action,
            details=details or "",
            changes=safe_changes,
        )
    except Exception:
        pass

    event_action = {
        "qr_created": "qr_code_created",
        "qr_updated": "qr_code_updated",
        "qr_reverted": "qr_code_reverted",
        "qr_disabled": "qr_code_disabled",
    }.get(action, action)

    event_changes = {}
    for field, entry in safe_changes.items():
        if field == "design_config":
            event_changes[field] = {
                "old": entry.get("old_summary") or summarize_design(entry.get("old")),
                "new": entry.get("new_summary") or summarize_design(entry.get("new")),
            }
        elif field == "is_enabled":
            event_changes[field] = {
                "old": entry.get("old_summary"),
                "new": entry.get("new_summary"),
            }
        else:
            event_changes[field] = {
                "old": entry.get("old"),
                "new": entry.get("new"),
            }

    try:
        log_event_activity(
            qr_code.event,
            user=user,
            action=event_action,
            details=details,
            changes=event_changes,
        )
    except Exception:
        pass


def log_qr_created(qr_code, *, user=None) -> None:
    log_qr_activity(
        qr_code,
        user=user,
        action="qr_created",
        details=f'QR code "{qr_code.label}" was created',
        changes={
            "label": {"old": None, "new": qr_code.label},
            "type": {"old": None, "new": qr_code.type},
        },
    )


def log_qr_updated(qr_code, *, user=None, changes: dict) -> None:
    if not changes:
        return
    log_qr_activity(
        qr_code,
        user=user,
        action="qr_updated",
        details=format_qr_update_details(qr_code.label, changes),
        changes=changes,
    )


def log_qr_reverted(qr_code, *, user=None, changes: dict, source_activity_id: str) -> None:
    log_qr_activity(
        qr_code,
        user=user,
        action="qr_reverted",
        details=f'Reverted QR "{qr_code.label}" to a previous version',
        changes={**changes, "_reverted_from": {"old": None, "new": source_activity_id}},
    )
