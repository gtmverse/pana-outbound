"""
Merge and validate business card lead capture JSON (template + per-card overrides).

Also maps visitor submissions onto canonical Lead columns (forms-parity ingest).
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

DEFAULT_LEAD_CAPTURE: Dict[str, Any] = {
    "enabled": False,
    "form_first": False,
    "header": {"title": ""},
    "cta_label": "Connect",
    "disclaimer": "",
    "hidden_fields": {},
    "fields": [],
    # When True, workspace “lead created” email triggers may run (visitor thank-you).
    "follow_up_email_enabled": True,
    # Popl-style intro email to the lead (Resend); scheduled after optional delay.
    "connection_follow_up_enabled": False,
    "connection_follow_up_delay_minutes": 30,
    "connection_follow_up_subject": (
        "Nice to connect — {{lead_first_name}} & {{member_name}}"
    ),
    "connection_follow_up_body": (
        "Hi {{lead_first_name}},\n\n"
        "You just connected with {{member_name}}. Reply to this email to continue the conversation.\n\n"
        "View their card: {{card_url}}\n\n"
        "— {{member_name}}"
    ),
    "connection_follow_up_cc": "",
    "connection_follow_up_bcc": "",
    # When True, CC the card owner on the same message so both are on the thread.
    "connection_follow_up_include_member_cc": True,
}

# Canonical Lead columns (plus display_name for full-name split).
CAPTURE_LEAD_SCALAR_FIELDS = frozenset(
    {
        "first_name",
        "last_name",
        "display_name",
        "email",
        "phone",
        "company",
        "job_title",
        "city",
        "state",
        "country",
        "linkedin_url",
        "website",
        "notes",
    }
)

# Opaque field ids that already mean a CRM column (defaults + common aliases).
CAPTURE_ID_TO_TARGET: Dict[str, str] = {
    "name": "display_name",
    "full_name": "display_name",
    "display_name": "display_name",
    "first_name": "first_name",
    "last_name": "last_name",
    "email": "email",
    "work_email": "email",
    "e_mail": "email",
    "phone": "phone",
    "mobile": "phone",
    "company": "company",
    "job_title": "job_title",
    "website": "website",
    "linkedin": "linkedin_url",
    "linkedin_url": "linkedin_url",
    "city": "city",
    "state": "state",
    "country": "country",
    "notes": "notes",
    "consent": "consent",
}

CAPTURE_TYPE_TO_TARGET: Dict[str, str] = {
    "email": "email",
    "phone": "phone",
}

_FIRST_NAME_LABEL = re.compile(r"\b(first|given)\s*name\b", re.I)


def _deep_merge(base: Dict[str, Any], override: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(base)
    for k, v in (override or {}).items():
        if (
            k in out
            and isinstance(out[k], dict)
            and isinstance(v, dict)
        ):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def merge_lead_capture_config(template, card) -> Dict[str, Any]:
    merged = dict(DEFAULT_LEAD_CAPTURE)
    if template is not None:
        tpl = getattr(template, "lead_capture_config", None) or {}
        merged = _deep_merge(merged, tpl if isinstance(tpl, dict) else {})
    # Fields after template merge (before per-card overrides).
    fields_after_template = list(merged.get("fields") or [])
    card_cfg = getattr(card, "lead_capture_config", None) or {}
    if isinstance(card_cfg, dict) and card_cfg:
        merged = _deep_merge(merged, card_cfg)
    # Per-card JSON may include fields: [] — list merge replaces entirely, which
    # would wipe template fields and yield an empty public form. Treat empty as
    # "inherit template fields" when the template had fields defined.
    if fields_after_template and not (merged.get("fields") or []):
        merged["fields"] = fields_after_template
    return merged


def validate_lead_submission(
    config: Dict[str, Any],
    values: Dict[str, Any],
) -> Tuple[bool, str, Dict[str, Any], str]:
    """
    Validate visitor submission against merged config.
    Returns (ok, error_message, normalized_values, primary_email).
    """
    if not config.get("enabled"):
        return False, "Lead capture is disabled.", {}, ""

    fields: List[Dict[str, Any]] = config.get("fields") or []
    if not isinstance(fields, list):
        return False, "Invalid lead form configuration.", {}, ""

    out: Dict[str, Any] = {}
    email_value: str | None = None

    for field in fields:
        if not isinstance(field, dict):
            continue
        fid = str(field.get("id") or "").strip()
        if not fid:
            continue
        ftype = (field.get("type") or "text").lower()
        required = bool(field.get("required"))
        raw = values.get(fid)
        if raw is None and isinstance(values, dict):
            raw = values.get(fid.replace("-", "_"))

        if ftype == "checkbox":
            checked = raw in (True, "true", "1", 1, "on")
            if required and not checked:
                return False, f"{field.get('label') or fid} is required.", {}, ""
            out[fid] = checked
            continue

        sval = raw if isinstance(raw, str) else ("" if raw is None else str(raw))
        sval = sval.strip()

        if required and not sval:
            return False, f"{field.get('label') or fid} is required.", {}, ""

        if not sval and not required:
            continue

        if ftype == "number":
            try:
                out[fid] = float(sval) if "." in sval else int(sval)
            except ValueError:
                return False, f"{field.get('label') or fid} must be a number.", {}, ""
        elif ftype == "dropdown":
            opts = field.get("options") or []
            if sval and opts and sval not in [str(o) for o in opts]:
                return False, f"{field.get('label') or fid} has an invalid option.", {}, ""
            out[fid] = sval
        elif ftype == "email":
            from django.core.validators import validate_email
            from django.core.exceptions import ValidationError

            try:
                validate_email(sval)
            except ValidationError:
                return False, f"{field.get('label') or fid} must be a valid email.", {}, ""
            out[fid] = sval
            email_value = sval
        elif ftype == "description":
            out[fid] = sval
        elif ftype == "file":
            from django.core.validators import URLValidator
            from django.core.exceptions import ValidationError

            val = URLValidator()
            try:
                val(sval)
            except ValidationError:
                return False, f"{field.get('label') or fid} must be a valid file URL.", {}, ""
            out[fid] = sval
        elif ftype == "text":
            out[fid] = sval
            if fid.lower() in ("email", "work_email", "e_mail"):
                from django.core.validators import validate_email
                from django.core.exceptions import ValidationError

                try:
                    validate_email(sval)
                except ValidationError:
                    return False, f"{field.get('label') or fid} must be a valid email.", {}, ""
                email_value = sval
        else:
            out[fid] = sval

    if not out:
        return False, "No field values submitted.", {}, ""

    if not email_value:
        em = out.get("email") or out.get("work_email")
        if isinstance(em, str) and em.strip():
            email_value = em.strip()

    if not email_value:
        return False, "An email address is required.", {}, ""

    return True, "", out, email_value


def _format_capture_value(raw: Any) -> Optional[str]:
    if raw is None or raw == "":
        return None
    if isinstance(raw, bool):
        return "Yes" if raw else "No"
    if isinstance(raw, (int, float)):
        return str(raw)
    text = str(raw).strip()
    return text or None


def _normalize_maps_to(raw: Any) -> str:
    if not isinstance(raw, str):
        return ""
    return raw.strip()


def _split_display_name(name: str) -> Tuple[str, str]:
    parts = name.split()
    if not parts:
        return "", ""
    if len(parts) == 1:
        return parts[0], ""
    return parts[0], " ".join(parts[1:])


def _label_to_capture_target(label: str) -> Optional[str]:
    """Infer a Lead target from a field label (forms LABEL_TO_LEAD_FIELD)."""
    from apps.forms.services.form_generator import LABEL_TO_LEAD_FIELD

    if not label:
        return None
    for pattern, canonical in LABEL_TO_LEAD_FIELD:
        if not pattern.search(label):
            continue
        # Forms map "Full name" / bare "Name" → first_name; keep a display-name split.
        if canonical == "first_name":
            if _FIRST_NAME_LABEL.search(label):
                return "first_name"
            return "display_name"
        return canonical
    return None


def _resolve_capture_field_target(
    field: Dict[str, Any],
    *,
    used_targets: set[str],
    custom_defs_by_name: Dict[str, Any],
    custom_names_by_norm: Dict[str, str],
) -> Optional[str]:
    """
    Resolve where one capture field should land.

    Priority: maps_to → canonical id → field type → label → workspace custom field.
    """
    from apps.leads.services.csv_field_mapper import (
        CUSTOM_FIELD_PREFIX,
        _normalize_key,
        _parse_custom_field_mapping,
    )

    maps_to = _normalize_maps_to(field.get("maps_to"))
    if maps_to:
        custom_name = _parse_custom_field_mapping(maps_to)
        if custom_name:
            if custom_name in custom_defs_by_name:
                return f"{CUSTOM_FIELD_PREFIX}{custom_name}"
            return None
        if maps_to in ("name", "full_name"):
            maps_to = "display_name"
        if maps_to == "consent" or maps_to in CAPTURE_LEAD_SCALAR_FIELDS:
            if maps_to != "notes" and maps_to in used_targets:
                return None
            return maps_to
        return None

    fid = str(field.get("id") or "").strip().lower()
    if fid in CAPTURE_ID_TO_TARGET:
        target = CAPTURE_ID_TO_TARGET[fid]
        if target != "notes" and target in used_targets:
            return None
        return target

    ftype = (field.get("type") or "text").lower()
    if ftype in CAPTURE_TYPE_TO_TARGET:
        target = CAPTURE_TYPE_TO_TARGET[ftype]
        if target in used_targets:
            return None
        return target

    label = str(field.get("label") or "")
    inferred = _label_to_capture_target(label)
    if inferred:
        if inferred != "notes" and inferred in used_targets:
            return None
        return inferred

    if label and custom_names_by_norm:
        custom_name = custom_names_by_norm.get(_normalize_key(label))
        if custom_name and custom_name in custom_defs_by_name:
            target = f"{CUSTOM_FIELD_PREFIX}{custom_name}"
            if target in used_targets:
                return None
            return target

    return None


def map_capture_values_to_lead(
    config: Dict[str, Any],
    normalized: Dict[str, Any],
    *,
    workspace_id=None,
    primary_email: str = "",
) -> Dict[str, Any]:
    """
    Map validated capture values onto Lead columns + custom_fields_data.

    Unmapped answers stay only in raw_payload (caller responsibility).
    """
    from apps.leads.services.csv_field_mapper import (
        CUSTOM_FIELD_PREFIX,
        _normalize_key,
        _parse_custom_field_mapping,
        get_workspace_lead_custom_fields,
    )
    from apps.leads.services.csv_import import _coerce_custom_field_value

    fields: List[Dict[str, Any]] = config.get("fields") or []
    if not isinstance(fields, list):
        fields = []

    custom_defs_by_name: Dict[str, Any] = {}
    custom_names_by_norm: Dict[str, str] = {}
    if workspace_id:
        for cf in get_workspace_lead_custom_fields(workspace_id):
            custom_defs_by_name[cf.name] = cf
            custom_names_by_norm[_normalize_key(cf.name)] = cf.name
            custom_names_by_norm[_normalize_key(cf.label)] = cf.name

    used_targets: set[str] = set()
    scalars: Dict[str, Any] = {}
    custom_fields_data: Dict[str, Any] = {}
    consent_given = False
    display_name_from_field = ""

    for field in fields:
        if not isinstance(field, dict):
            continue
        fid = str(field.get("id") or "").strip()
        if not fid or fid not in normalized:
            continue

        raw = normalized[fid]
        target = _resolve_capture_field_target(
            field,
            used_targets=used_targets,
            custom_defs_by_name=custom_defs_by_name,
            custom_names_by_norm=custom_names_by_norm,
        )
        if not target:
            continue

        if target == "consent":
            consent_given = raw in (True, "true", "1", 1, "on", "Yes")
            used_targets.add("consent")
            continue

        custom_name = _parse_custom_field_mapping(target)
        if custom_name:
            field_def = custom_defs_by_name.get(custom_name)
            if not field_def:
                continue
            if isinstance(raw, bool):
                coerced = raw
            elif isinstance(raw, (int, float)):
                coerced = raw
            else:
                coerced = _coerce_custom_field_value(field_def, str(raw).strip())
            if coerced is not None:
                custom_fields_data[custom_name] = coerced
                used_targets.add(target)
            continue

        formatted = _format_capture_value(raw)
        if formatted is None:
            continue

        if target == "display_name":
            display_name_from_field = formatted
            used_targets.add("display_name")
            used_targets.add("first_name")
            used_targets.add("last_name")
            continue

        if target == "notes":
            existing = (scalars.get("notes") or "").strip()
            label = str(field.get("label") or fid)
            line = f"{label}: {formatted}"
            scalars["notes"] = f"{existing}\n{line}".strip() if existing else line
            used_targets.add("notes")
            continue

        if target in CAPTURE_LEAD_SCALAR_FIELDS:
            scalars[target] = formatted
            used_targets.add(target)

    first = (scalars.get("first_name") or "").strip()
    last = (scalars.get("last_name") or "").strip()
    if not first and not last and display_name_from_field:
        first, last = _split_display_name(display_name_from_field)

    display_name = (
        display_name_from_field
        or (scalars.get("display_name") or "").strip()
        or f"{first} {last}".strip()
        or primary_email
    )

    phone_raw = (scalars.get("phone") or "").strip()
    email = (scalars.get("email") or "").strip() or primary_email

    # Legacy: consent checkbox keyed as "consent" without maps_to.
    if "consent" not in used_targets and "consent" in normalized:
        consent_given = normalized.get("consent") in (
            True,
            "true",
            "1",
            1,
            "on",
            "Yes",
        )

    return {
        "first_name": first or display_name[:150],
        "last_name": last,
        "display_name": display_name[:300],
        "email": email,
        "company": (scalars.get("company") or "")[:150],
        "job_title": (scalars.get("job_title") or "")[:150],
        "phone": phone_raw[:50] if phone_raw else None,
        "website": (scalars.get("website") or "")[:500],
        "linkedin_url": (scalars.get("linkedin_url") or "")[:500],
        "city": (scalars.get("city") or "")[:100],
        "state": (scalars.get("state") or "")[:100],
        "country": (scalars.get("country") or "")[:100],
        "notes": scalars.get("notes") or "",
        "custom_fields_data": custom_fields_data,
        "consent_given": bool(consent_given),
    }
