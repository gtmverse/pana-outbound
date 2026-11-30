"""
Hybrid CSV field mapping: rule-based first, OpenAI fallback when required fields missing.
"""
import json
import os
import re
from typing import Optional

from apps.leads.services.csv_import_fields import IMPORT_FIELDS

# Every lead field a column can map to (see csv_import_fields).
CANONICAL_FIELDS = [f.key for f in IMPORT_FIELDS]

CUSTOM_FIELD_PREFIX = "custom:"

# Header spellings auto-mapped to each field, compared via _normalize_key.
FIELD_MAPPINGS = {f.key: list(f.aliases) for f in IMPORT_FIELDS}


def _normalize_key(k: str) -> str:
    # DictReader uses None for leftover/unnamed columns (trailing commas).
    return re.sub(r"[^a-z0-9]", "", str(k or "").lower())


def _parse_custom_field_mapping(canonical: str) -> Optional[str]:
    """Return custom field name when canonical is custom:<name>, else None."""
    if not isinstance(canonical, str) or not canonical.startswith(CUSTOM_FIELD_PREFIX):
        return None
    name = canonical[len(CUSTOM_FIELD_PREFIX) :].strip()
    return name or None


def get_workspace_lead_custom_fields(workspace_id):
    from apps.custom_fields.models import CustomField

    return list(
        CustomField.objects.filter(
            workspace_id=workspace_id,
            category="lead",
            is_active=True,
        ).only("name", "label", "type", "options")
    )


def get_custom_field_rule_mapping(headers: list, custom_fields) -> dict:
    """Match CSV headers to workspace lead custom fields by name or label."""
    if not custom_fields:
        return {}

    usable = [h for h in headers if h is not None and str(h).strip() != ""]
    norm_headers = {h: _normalize_key(h) for h in usable}
    mapping = {}
    for field in custom_fields:
        targets = {_normalize_key(field.name), _normalize_key(field.label)}
        for h, norm_h in norm_headers.items():
            if h in mapping:
                continue
            if norm_h in targets:
                mapping[h] = f"{CUSTOM_FIELD_PREFIX}{field.name}"
                break
    return mapping


def get_rule_based_mapping(headers: list, custom_fields=None) -> dict:
    """Returns {csv_header: canonical_field} for headers that match our rules.

    Exact names win over the "starts with email/phone" fallback, so a column
    such as "Email Consent" goes to its own field rather than to Email.
    """
    usable = [h for h in headers if h is not None and str(h).strip() != ""]
    norm_headers = {h: _normalize_key(h) for h in usable}
    mapping = {}
    for canonical, aliases in FIELD_MAPPINGS.items():
        for alias in aliases:
            norm_alias = _normalize_key(alias)
            for h, norm_h in norm_headers.items():
                if norm_h == norm_alias and h not in mapping:
                    mapping[h] = canonical
                    break

    for h, target in get_custom_field_rule_mapping(usable, custom_fields).items():
        if h not in mapping:
            mapping[h] = target

    # "Phone Number", "Email (work)": one more column each for email/phone.
    for canonical in ("email", "phone"):
        for h, norm_h in norm_headers.items():
            if norm_h.startswith(canonical) and h not in mapping:
                mapping[h] = canonical
                break
    return mapping


def infer_mapping_with_openai(headers: list) -> Optional[dict]:
    """
    Use OpenAI to infer {csv_header: canonical_field} mapping.
    Returns None if API fails or key is missing.
    """
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        return None

    try:
        from openai import OpenAI

        client = OpenAI(api_key=api_key)

        prompt = f"""Given these CSV column headers: {json.dumps(headers)}

Map each header to exactly one of these canonical fields (use "none" for unmapped):
{json.dumps(CANONICAL_FIELDS)}

Return ONLY a JSON object: {{"Header Name": "canonical_field", ...}}
Example: {{"Email 1": "email", "Phone 1": "phone", "First Name": "first_name"}}
Do not include headers that map to "none"."""

        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            temperature=0,
        )
        text = response.choices[0].message.content.strip()
        # Handle markdown code blocks
        if text.startswith("```"):
            text = text.split("```")[1].replace("json", "").strip()
        mapping = json.loads(text)
        # Validate: only allow canonical fields
        validated = {}
        for h, c in mapping.items():
            if h in headers and c in CANONICAL_FIELDS:
                validated[h] = c
        return validated
    except Exception:
        return None


def get_hybrid_mapping(headers: list, custom_fields=None) -> tuple:
    """
    Returns (mapping, used_llm).
    mapping: {csv_header: canonical_field}
    used_llm: True if we fell back to OpenAI.
    """
    mapping = get_rule_based_mapping(headers, custom_fields=custom_fields)
    if mapping_identity_error(mapping) is None:
        return mapping, False

    # Rule-based failed for required fields; try OpenAI
    llm_mapping = infer_mapping_with_openai(headers)
    if llm_mapping:
        return llm_mapping, True
    return mapping, False


def parse_mapping_param(raw) -> Optional[dict]:
    """Parse mapping from JSON string or dict (multipart form field)."""
    if raw is None or raw == "":
        return None
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        import json

        return json.loads(raw)
    return None


def validate_user_mapping(
    mapping: dict,
    headers: list,
    workspace_id=None,
) -> tuple:
    """
    Validate user-provided {csv_header: canonical_field}.
    Returns (validated_mapping, error_message). error_message is None when valid.
    """
    if not isinstance(mapping, dict):
        return {}, "mapping must be a JSON object"

    allowed_custom = set()
    if workspace_id:
        allowed_custom = {
            f.name for f in get_workspace_lead_custom_fields(workspace_id)
        }

    validated = {}
    for csv_header, canonical in mapping.items():
        if csv_header not in headers:
            continue
        if not canonical or canonical in ("none", "__none__", "skip"):
            continue

        custom_name = _parse_custom_field_mapping(canonical)
        if custom_name:
            if custom_name in allowed_custom:
                validated[csv_header] = f"{CUSTOM_FIELD_PREFIX}{custom_name}"
            continue

        if canonical in CANONICAL_FIELDS:
            validated[csv_header] = canonical

    error = mapping_identity_error(validated)
    if error:
        return validated, error

    return validated, None


def mapping_identity_error(mapping: dict) -> Optional[str]:
    """A lead is identified by First Name (or Full Name) + Company; email and
    phone are optional."""
    fields = set(mapping.values())
    has_first_name = bool(fields & {"first_name", "display_name"})
    has_company = "company" in fields
    if has_first_name and has_company:
        return None
    if not has_first_name and not has_company:
        return "Map columns to First Name (or Full Name) and Company"
    if not has_company:
        return "Map a column to Company"
    return "Map a column to First Name (or Full Name)"


def get_field_from_row(row: dict, canonical_field: str, mapping: dict) -> str:
    """Extract canonical field from row using the given mapping.
    Tries all csv headers mapped to this canonical, returns first non-empty value.
    """
    for csv_header, canonical in mapping.items():
        if canonical == canonical_field and csv_header in row:
            val = str(row[csv_header]).strip()
            if val:
                return val
    return ""
