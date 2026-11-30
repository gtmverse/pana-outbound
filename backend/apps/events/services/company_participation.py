"""Company participation modes for sponsored (third-party) events."""

from __future__ import annotations

PARTICIPATION_MODE_KEYS = ("attend", "sponsor_exhibit", "speak")

MODE_LABELS = {
    "attend": "Attending",
    "sponsor_exhibit": "Sponsoring / exhibiting",
    "speak": "Speaking",
}


def default_company_participation() -> dict:
    return {
        "attend": False,
        "sponsor_exhibit": False,
        "speak": False,
        "sponsor_tier": "",
        "booth_number": "",
        "session_title": "",
        "speaker_name": "",
        "session_date": "",
        "session_time": "",
        "session_location": "",
    }


def normalize_company_participation(raw) -> dict:
    base = default_company_participation()
    if not isinstance(raw, dict):
        return base
    for key in PARTICIPATION_MODE_KEYS:
        base[key] = bool(raw.get(key))
    for key in (
        "sponsor_tier",
        "booth_number",
        "session_title",
        "speaker_name",
        "session_date",
        "session_time",
        "session_location",
    ):
        base[key] = str(raw.get(key) or "").strip()
    return base


def active_participation_modes(participation: dict | None) -> list[str]:
    normalized = normalize_company_participation(participation)
    return [key for key in PARTICIPATION_MODE_KEYS if normalized.get(key)]


def participation_modes_label(participation: dict | None) -> str:
    modes = active_participation_modes(participation)
    if not modes:
        return ""
    return ", ".join(MODE_LABELS.get(mode, mode) for mode in modes)


def is_sponsored_from_custom_fields(custom_fields_data) -> bool:
    if not isinstance(custom_fields_data, dict):
        return True
    return custom_fields_data.get("event_participation") != "owned"


def validate_company_participation_for_event(participation, *, is_sponsored: bool) -> dict:
    if not is_sponsored:
        return {}
    return normalize_company_participation(participation)
