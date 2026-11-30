"""
Normalize multi-value contact fields from business-card OCR.

Primary Lead.email / Lead.phone stay the identity fields; extras live in
additional_emails / additional_phones. Phone slash groups are expanded, e.g.:

  +91 98765 43210 / 11 / 12
  +91 98765 43210 / +91 90000 00002
  022-1234 5678 / 5679
"""

from __future__ import annotations

import re
from typing import Any

from apps.leads.services.lead_dedup import normalize_lead_email

PHONE_TYPE_MOBILE = "mobile"
PHONE_TYPE_LANDLINE = "landline"
PHONE_TYPE_WHATSAPP = "whatsapp"
PHONE_TYPE_FAX = "fax"
PHONE_TYPE_UNKNOWN = "unknown"

_VALID_PHONE_TYPES = frozenset(
    {
        PHONE_TYPE_MOBILE,
        PHONE_TYPE_LANDLINE,
        PHONE_TYPE_WHATSAPP,
        PHONE_TYPE_FAX,
        PHONE_TYPE_UNKNOWN,
    }
)

_EMAIL_LABELS = frozenset({"work", "personal", "other"})

# Segments that look like a full phone (landline or mobile), not a 2–4 digit suffix.
_MIN_FULL_PHONE_DIGITS = 7
_MAX_SUFFIX_DIGITS = 4

# Split multi-number lines on slash / pipe / bullet / "or" / "and"
_SPLIT_RE = re.compile(
    r"\s*(?:/|\||•|·|;|,|\bor\b|\band\b)\s*",
    re.IGNORECASE,
)

_LABEL_HINT_RE = re.compile(
    r"\b(whats?app|wa|mobile|cell|mobi|tel|phone|ph|landline|ll|fax|office|"
    r"direct|res|residence|home|work)\b[:\.\-]?\s*",
    re.IGNORECASE,
)

_WHATSAPP_HINT = re.compile(r"whats?app|\bwa\b", re.IGNORECASE)
_FAX_HINT = re.compile(r"\bfax\b", re.IGNORECASE)
_LANDLINE_HINT = re.compile(
    r"landline|\boffice\b|\btel\b|\bll\b|\bres(idence)?\b|\bhome\b",
    re.IGNORECASE,
)
_MOBILE_HINT = re.compile(r"mobile|\bcell\b|\bmobi\b|\bph\b|\bphone\b", re.IGNORECASE)

# Indian landline: STD code often 2–4 digits after +91 / 0
_IN_LANDLINE_RE = re.compile(
    r"^(?:\+?91[\s\-.]*)?0?(?:[2-9]\d{1,3})[\s\-.]*\d{6,8}$"
)
# Generic: starts with 0 + area code, or short national numbers with separators
_GENERIC_LANDLINE_RE = re.compile(
    r"^0\d{1,4}[\s\-.]+\d{5,8}$|^\(\d{2,5}\)[\s\-.]*\d{5,8}$"
)


def digits_only(value: str) -> str:
    return re.sub(r"\D", "", value or "")


def _strip_label_prefix(segment: str) -> tuple[str, str]:
    """Return (cleaned_segment, hint_from_label)."""
    hints: list[str] = []
    cleaned = (segment or "").strip()
    while True:
        match = _LABEL_HINT_RE.match(cleaned)
        if not match:
            break
        hints.append(match.group(1).lower())
        cleaned = cleaned[match.end() :].strip()
    return cleaned, " ".join(hints)


def infer_phone_type(raw: str, *, hint: str = "", value: str = "") -> str:
    blob = f"{hint} {raw} {value}".strip()
    if _WHATSAPP_HINT.search(blob):
        return PHONE_TYPE_WHATSAPP
    if _FAX_HINT.search(blob):
        return PHONE_TYPE_FAX
    if _LANDLINE_HINT.search(blob):
        return PHONE_TYPE_LANDLINE
    if _MOBILE_HINT.search(blob):
        return PHONE_TYPE_MOBILE

    digs = digits_only(value or raw)
    display = (value or raw or "").strip()
    # Indian mobile: 10 digits starting 6–9, optional +91
    if re.fullmatch(r"(?:91)?[6-9]\d{9}", digs):
        return PHONE_TYPE_MOBILE
    if _IN_LANDLINE_RE.match(re.sub(r"\s+", " ", display)) or _GENERIC_LANDLINE_RE.match(
        re.sub(r"\s+", " ", display)
    ):
        return PHONE_TYPE_LANDLINE
    # Shorter national numbers with leading 0 → landline
    if digs.startswith("0") and 8 <= len(digs) <= 11:
        return PHONE_TYPE_LANDLINE
    if 10 <= len(digs) <= 13:
        return PHONE_TYPE_MOBILE
    if 7 <= len(digs) <= 9:
        return PHONE_TYPE_LANDLINE
    return PHONE_TYPE_UNKNOWN


def format_phone_display(raw: str) -> str:
    """Compact whitespace while keeping leading + and useful separators."""
    text = re.sub(r"\s+", " ", (raw or "").strip())
    text = re.sub(r"\s*([\-./()])\s*", r"\1", text)
    return text[:50]


def _replace_suffix(base_digits: str, suffix_digits: str) -> str | None:
    if not base_digits or not suffix_digits:
        return None
    if len(suffix_digits) > _MAX_SUFFIX_DIGITS:
        return None
    if len(suffix_digits) >= len(base_digits):
        return None
    return base_digits[: -len(suffix_digits)] + suffix_digits


def _apply_prefix_style(base_raw: str, new_digits: str) -> str:
    """
    Prefer keeping a leading +country from the base when rebuilding a number.
    """
    base = format_phone_display(base_raw)
    if base.startswith("+"):
        # Keep + and country-ish prefix length from original digit count delta.
        base_digs = digits_only(base)
        if len(new_digits) >= len(base_digs):
            # Same or longer — format as +{digits}
            return f"+{new_digits}"[:50]
        # Shouldn't happen for suffix replace; fall through
        return f"+{new_digits}"[:50]
    return new_digits[:50]


def expand_phone_slash_group(raw: str) -> list[dict[str, str]]:
    """
    Expand one OCR phone line that may contain multiple numbers.

    Returns list of {value, type, label, raw}.
    """
    raw = (raw or "").strip()
    if not raw:
        return []

    cleaned_line, line_hint = _strip_label_prefix(raw)
    # If no slash-like separators, treat as a single number (still may have spaces).
    if not re.search(r"[/|•·;,]|\bor\b|\band\b", cleaned_line, re.IGNORECASE):
        value = format_phone_display(cleaned_line)
        digs = digits_only(value)
        if len(digs) < 6:
            return []
        phone_type = infer_phone_type(raw, hint=line_hint, value=value)
        return [
            {
                "value": value[:50],
                "type": phone_type,
                "label": "",
                "raw": raw[:120],
            }
        ]

    parts = [p for p in _SPLIT_RE.split(cleaned_line) if p and p.strip()]
    results: list[dict[str, str]] = []
    base_raw = ""
    base_digits = ""

    for part in parts:
        segment, seg_hint = _strip_label_prefix(part)
        hint = f"{line_hint} {seg_hint}".strip()
        digs = digits_only(segment)
        if not digs:
            continue

        if len(digs) >= _MIN_FULL_PHONE_DIGITS:
            value = format_phone_display(segment)
            base_raw = value
            base_digits = digs
            phone_type = infer_phone_type(segment, hint=hint, value=value)
            results.append(
                {
                    "value": value[:50],
                    "type": phone_type,
                    "label": "",
                    "raw": part.strip()[:120],
                }
            )
            continue

        # Short suffix relative to previous full number
        if base_digits and 1 <= len(digs) <= _MAX_SUFFIX_DIGITS:
            expanded = _replace_suffix(base_digits, digs)
            if not expanded:
                continue
            value = _apply_prefix_style(base_raw, expanded)
            phone_type = infer_phone_type(raw, hint=hint, value=value)
            results.append(
                {
                    "value": value[:50],
                    "type": phone_type,
                    "label": "",
                    "raw": part.strip()[:120],
                }
            )
            continue

        # Mid-length orphan — keep if plausible landline fragment with enough digits
        if len(digs) >= 6:
            value = format_phone_display(segment)
            results.append(
                {
                    "value": value[:50],
                    "type": infer_phone_type(segment, hint=hint, value=value),
                    "label": "",
                    "raw": part.strip()[:120],
                }
            )

    return _dedupe_phones(results)


def _dedupe_phones(phones: list[dict[str, str]]) -> list[dict[str, str]]:
    seen: set[str] = set()
    out: list[dict[str, str]] = []
    for item in phones:
        digs = digits_only(item.get("value") or "")
        if not digs:
            continue
        # Normalize leading country 91 vs local 10-digit for India
        keys = {digs}
        if digs.startswith("91") and len(digs) == 12:
            keys.add(digs[2:])
        elif len(digs) == 10:
            keys.add("91" + digs)
        if keys & seen:
            continue
        seen.update(keys)
        ptype = (item.get("type") or PHONE_TYPE_UNKNOWN).lower()
        if ptype not in _VALID_PHONE_TYPES:
            ptype = PHONE_TYPE_UNKNOWN
        out.append(
            {
                "value": str(item.get("value") or "")[:50],
                "type": ptype,
                "label": str(item.get("label") or "")[:40],
                "raw": str(item.get("raw") or "")[:120],
            }
        )
    return out


def normalize_phone_entries(raw_phones: Any, *, fallback_phone: str = "") -> list[dict[str, str]]:
    """
    Accept vision/Textract phone payloads (str | list) and return normalized entries.
    """
    collected: list[dict[str, str]] = []

    def _consume(item: Any) -> None:
        if item is None:
            return
        if isinstance(item, dict):
            value = str(item.get("value") or item.get("number") or item.get("phone") or "").strip()
            if not value:
                return
            expanded = expand_phone_slash_group(value)
            override_type = str(item.get("type") or "").strip().lower()
            label = str(item.get("label") or "")[:40]
            if expanded:
                for entry in expanded:
                    if override_type in _VALID_PHONE_TYPES and override_type != PHONE_TYPE_UNKNOWN:
                        # Keep model type when explicit and not conflicting with whatsapp/fax hints
                        if entry["type"] in (PHONE_TYPE_UNKNOWN, PHONE_TYPE_MOBILE, PHONE_TYPE_LANDLINE):
                            if override_type in (PHONE_TYPE_WHATSAPP, PHONE_TYPE_FAX):
                                entry["type"] = override_type
                            elif entry["type"] == PHONE_TYPE_UNKNOWN:
                                entry["type"] = override_type
                    if label:
                        entry["label"] = label
                collected.extend(expanded)
            return
        text = str(item).strip()
        if text:
            collected.extend(expand_phone_slash_group(text))

    if isinstance(raw_phones, list):
        for item in raw_phones:
            _consume(item)
    elif raw_phones:
        _consume(raw_phones)

    if fallback_phone and not collected:
        collected.extend(expand_phone_slash_group(str(fallback_phone)))
    elif fallback_phone:
        # Merge fallback if somehow only extras came through arrays
        collected.extend(expand_phone_slash_group(str(fallback_phone)))

    return _dedupe_phones(collected)


def normalize_email_entries(raw_emails: Any, *, fallback_email: str = "") -> list[dict[str, str]]:
    collected: list[dict[str, str]] = []

    def _add(value: str, label: str = "") -> None:
        email = normalize_lead_email(value)
        if not email:
            return
        lbl = (label or "other").strip().lower()
        if lbl not in _EMAIL_LABELS:
            lbl = "other"
        collected.append({"value": email, "label": lbl})

    if isinstance(raw_emails, list):
        for item in raw_emails:
            if isinstance(item, dict):
                _add(
                    str(item.get("value") or item.get("email") or ""),
                    str(item.get("label") or ""),
                )
            elif item:
                _add(str(item))
    elif raw_emails:
        # May be "a@x.com / b@y.com"
        text = str(raw_emails)
        for part in re.split(r"[/|,;\s]+", text):
            if "@" in part:
                _add(part)

    if fallback_email:
        _add(str(fallback_email))

    seen: set[str] = set()
    out: list[dict[str, str]] = []
    for item in collected:
        key = item["value"].lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def pick_primary_phone(phones: list[dict[str, str]]) -> str:
    if not phones:
        return ""
    priority = {
        PHONE_TYPE_WHATSAPP: 0,
        PHONE_TYPE_MOBILE: 1,
        PHONE_TYPE_UNKNOWN: 2,
        PHONE_TYPE_LANDLINE: 3,
        PHONE_TYPE_FAX: 4,
    }
    ordered = sorted(
        phones,
        key=lambda p: (priority.get(p.get("type") or "", 9), phones.index(p)),
    )
    return (ordered[0].get("value") or "")[:50]


def pick_primary_email(emails: list[dict[str, str]]) -> str:
    if not emails:
        return ""
    # Prefer work, then unlabeled/other, then personal
    priority = {"work": 0, "other": 1, "personal": 2}
    ordered = sorted(
        emails,
        key=lambda e: (priority.get(e.get("label") or "other", 9), emails.index(e)),
    )
    return ordered[0].get("value") or ""


def normalize_address(raw: Any) -> dict[str, str]:
    empty = {
        "street": "",
        "city": "",
        "state": "",
        "postal": "",
        "country": "",
        "raw": "",
    }
    if not raw:
        return empty
    if isinstance(raw, str):
        text = raw.strip()
        return {**empty, "raw": text[:500]}
    if not isinstance(raw, dict):
        return empty
    out = {
        "street": str(raw.get("street") or raw.get("line1") or "")[:255],
        "city": str(raw.get("city") or "")[:100],
        "state": str(raw.get("state") or raw.get("region") or "")[:100],
        "postal": str(raw.get("postal") or raw.get("zip") or "")[:30],
        "country": str(raw.get("country") or "")[:100],
        "raw": str(raw.get("raw") or "")[:500],
    }
    if not out["raw"]:
        parts = [
            out["street"],
            out["city"],
            out["state"],
            out["postal"],
            out["country"],
        ]
        out["raw"] = ", ".join(p for p in parts if p)[:500]
    return out


def apply_multi_contact_fields(extracted: dict) -> dict:
    """
    Enrich an OCR extracted dict with emails[], phones[], address{}, and
    sync flat primary email/phone for backward compatibility.
    """
    result = dict(extracted or {})

    emails = normalize_email_entries(
        result.get("emails"),
        fallback_email=str(result.get("email") or ""),
    )
    phones = normalize_phone_entries(
        result.get("phones"),
        fallback_phone=str(result.get("phone") or ""),
    )
    address = normalize_address(result.get("address"))

    primary_email = pick_primary_email(emails)
    primary_phone = pick_primary_phone(phones)

    result["emails"] = emails
    result["phones"] = phones
    result["address"] = address
    result["email"] = primary_email
    result["phone"] = primary_phone
    return result


def extras_for_lead(extracted: dict) -> dict[str, Any]:
    """
    Build Lead field payload for additional contacts + address geo.
    Primary email/phone are returned separately by extracted_to_lead_fields.
    """
    extracted = extracted or {}
    emails = list(extracted.get("emails") or [])
    phones = list(extracted.get("phones") or [])
    primary_email = (extracted.get("email") or "").strip().lower()
    primary_phone_digits = digits_only(extracted.get("phone") or "")

    additional_emails = [
        e
        for e in emails
        if (e.get("value") or "").strip().lower() != primary_email
    ]
    def _phone_keys(digs: str) -> set[str]:
        if not digs:
            return set()
        keys = {digs}
        if digs.startswith("91") and len(digs) == 12:
            keys.add(digs[2:])
        elif len(digs) == 10:
            keys.add("91" + digs)
        return keys

    primary_keys = _phone_keys(primary_phone_digits)
    additional_phones = []
    for p in phones:
        digs = digits_only(p.get("value") or "")
        if not digs:
            continue
        if primary_keys and (_phone_keys(digs) & primary_keys):
            continue
        additional_phones.append(p)

    address = normalize_address(extracted.get("address"))
    return {
        "additional_emails": additional_emails,
        "additional_phones": additional_phones,
        "address": address.get("raw") or "",
        "city": address.get("city") or "",
        "state": address.get("state") or "",
        "country": address.get("country") or "",
    }


def merge_additional_list(
    existing: list | None,
    incoming: list | None,
    *,
    key_fn,
) -> list:
    """Union lists by key_fn, preserving existing order then new items."""
    out: list = []
    seen: set[str] = set()
    for item in list(existing or []) + list(incoming or []):
        if not isinstance(item, dict):
            continue
        key = key_fn(item)
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out
