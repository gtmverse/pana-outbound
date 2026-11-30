"""
Attendee badge design: what an organiser can change about the pass, and nothing else.

The design is stored on ``Event.badge_design`` and sent with every attendee pass.
Anything missing or invalid is dropped, so the badge falls back to its preset look.
The renderer (EventBadge.tsx in frontend/ and share/) reads the same keys.
"""

from __future__ import annotations

import re
from typing import Any

PRESETS = ("ticket", "minimal", "midnight", "bold")
HEADER_STYLES = ("pattern", "solid", "image")
ROLES = ("attendee", "speaker", "vip", "sponsor", "exhibitor", "staff", "press", "guest")
SHOW_KEYS = (
    "lanyard",
    "logo",
    "dates",
    "venue",
    "company",
    "job_title",
    "seal",
    "cover_image",
    "effects",
)
PRINT_SIZES = ("3x4", "4x3", "4x6", "a6", "cr80")
TEXT_LIMITS = {"organizer": 40, "admit": 20, "scan": 24}
ROLE_LABEL_LIMIT = 18
URL_LIMIT = 1000

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
# Google Fonts family names: letters, digits and spaces only (used in CSS and a URL).
_FONT = re.compile(r"^[A-Za-z0-9 ]{1,40}$")


def _hex(value: Any) -> str:
    text = str(value or "").strip()
    return text.lower() if _HEX.match(text) else ""


def _text(value: Any, limit: int) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    return text[:limit]


def _font(value: Any) -> str:
    text = str(value or "").strip()
    return text if _FONT.match(text) else ""


def _https_url(value: Any) -> str:
    text = str(value or "").strip()
    if not text.lower().startswith("https://") or len(text) > URL_LIMIT:
        return ""
    if any(ch in text for ch in "\"'<>() \n\r\t"):
        return ""
    return text


def _compact(data: dict) -> dict:
    return {k: v for k, v in data.items() if v not in ("", None, {})}


def sanitize_badge_design(raw: Any) -> dict:
    """Return a clean design dict; unknown keys and bad values are removed."""
    if not isinstance(raw, dict):
        return {}

    out: dict[str, Any] = {"version": 1}

    preset = str(raw.get("preset") or "").strip()
    if preset in PRESETS:
        out["preset"] = preset

    accent = _hex(raw.get("accent"))
    if accent:
        out["accent"] = accent

    header = raw.get("header") if isinstance(raw.get("header"), dict) else {}
    header_style = str(header.get("style") or "").strip()
    out["header"] = _compact(
        {
            "style": header_style if header_style in HEADER_STYLES else "",
            "color": _hex(header.get("color")),
            "ink": _hex(header.get("ink")),
            "image_url": _https_url(header.get("image_url")),
        }
    )

    body = raw.get("body") if isinstance(raw.get("body"), dict) else {}
    out["body"] = _compact({"color": _hex(body.get("color")), "ink": _hex(body.get("ink"))})

    fonts = raw.get("fonts") if isinstance(raw.get("fonts"), dict) else {}
    out["fonts"] = _compact({"heading": _font(fonts.get("heading")), "name": _font(fonts.get("name"))})

    texts = raw.get("texts") if isinstance(raw.get("texts"), dict) else {}
    out["texts"] = _compact({key: _text(texts.get(key), limit) for key, limit in TEXT_LIMITS.items()})

    roles_in = raw.get("roles") if isinstance(raw.get("roles"), dict) else {}
    roles: dict[str, dict] = {}
    for role in ROLES:
        row = roles_in.get(role)
        if not isinstance(row, dict):
            continue
        clean = _compact({"label": _text(row.get("label"), ROLE_LABEL_LIMIT), "color": _hex(row.get("color"))})
        if clean:
            roles[role] = clean
    out["roles"] = roles

    show_in = raw.get("show") if isinstance(raw.get("show"), dict) else {}
    out["show"] = {key: bool(show_in[key]) for key in SHOW_KEYS if isinstance(show_in.get(key), bool)}

    print_in = raw.get("print") if isinstance(raw.get("print"), dict) else {}
    print_size = str(print_in.get("size") or "").strip()
    out["print"] = {"size": print_size} if print_size in PRINT_SIZES else {}

    return _compact(out) if len(_compact(out)) > 1 else {}
