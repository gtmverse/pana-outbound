"""
Zoho CRM Contacts field provisioning for the event fields in crm_fields.

Provisioning lists the Contacts module's fields, reuses one that already has
our label (or an alias), creates the rest, and stores the resolved api_name per
logical field on Connection.config:

    Event Name                  text
    Event Notes                 textarea (large)
    Event Lead Interest Level   picklist
    Event Lead Tags             multiselectpicklist
    Next Follow-up Date         datetime
    LinkedIn Profile            website
    Pana Lead URL               website

Lead Source is Zoho's own "Lead Source" picklist on Contacts: it is matched by
label like any other field and gains a "Pana Outbound" option.

Zoho names a created field's api_name itself, so the module's fields are
listed again after creating to learn it. Field creation needs the
ZohoCRM.settings.fields scope, which ZOHO_SCOPES grants via ZohoCRM.settings.ALL.
"""

from __future__ import annotations

import logging

import requests

from apps.integrations.services import crm_fields
from apps.integrations.services.attio_attributes import NEXT_FOLLOW_UP_DATE

logger = logging.getLogger(__name__)

CONFIG_KEY = "zoho_contact_fields"
MODULE = "Contacts"
SETTINGS_API_VERSION = "v6"

_KIND_TO_TYPE = {
    crm_fields.TEXT: "text",
    crm_fields.LONG_TEXT: "textarea",
    crm_fields.SELECT: "picklist",
    crm_fields.MULTISELECT: "multiselectpicklist",
    crm_fields.DATETIME: "datetime",
    crm_fields.URL: "website",
}

_TEXT_TYPES = {"text", "textarea", "website"}
_OPTION_TYPES = {"picklist", "multiselectpicklist"}
_SUPPORTED_TYPES = _TEXT_TYPES | _OPTION_TYPES | {"datetime", "date"}

_DEFAULT_TEXT_LENGTH = 255
_LARGE_TEXTAREA_LENGTH = 32_000

_TIMEOUT = 20


def _headers(access_token: str) -> dict:
    return {"Authorization": f"Zoho-oauthtoken {access_token}", "Content-Type": "application/json"}


def _settings_url(integration, suffix: str = "") -> str:
    from apps.integrations.services.zohocrmservice import _api_domain_for

    return f"{_api_domain_for(integration)}/crm/{SETTINGS_API_VERSION}/settings/fields{suffix}"


# ---------------------------------------------------------------------------
# Zoho API helpers
# ---------------------------------------------------------------------------

def list_contact_fields(integration, access_token: str) -> tuple[list[dict], str | None]:
    try:
        resp = requests.get(
            _settings_url(integration),
            headers=_headers(access_token),
            params={"module": MODULE},
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return [], str(exc)
    if resp.status_code != 200:
        return [], f"HTTP {resp.status_code}: {resp.text[:300]}"
    try:
        return (resp.json() or {}).get("fields") or [], None
    except ValueError:
        return [], "Zoho returned an unreadable field list"


def _label_of(field: dict) -> str:
    return (field.get("field_label") or field.get("display_label") or "").strip().lower()


def _find_existing(fields: list[dict], spec: dict) -> dict | None:
    live = [field for field in fields if not field.get("read_only")]
    for label in crm_fields.labels_for(spec):
        for field in live:
            if _label_of(field) == label:
                return field
    return None


def _create_payload(spec: dict) -> dict:
    data_type = _KIND_TO_TYPE[spec["kind"]]
    field: dict = {"field_label": spec["label"], "data_type": data_type}
    if data_type == "text":
        field["length"] = _DEFAULT_TEXT_LENGTH
    elif data_type == "textarea":
        field["textarea"] = {"type": "large"}
    elif data_type in _OPTION_TYPES:
        field["pick_list_values"] = [
            {"display_value": title, "actual_value": title} for title in spec["options"]
        ]
    return field


def _create_field(integration, access_token: str, spec: dict) -> str | None:
    """Create one field. Returns an error string, or None."""
    try:
        resp = requests.post(
            _settings_url(integration),
            headers=_headers(access_token),
            params={"module": MODULE},
            json={"fields": [_create_payload(spec)]},
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return str(exc)
    if resp.status_code not in (200, 201):
        return f"HTTP {resp.status_code}: {resp.text[:300]}"
    try:
        row = ((resp.json() or {}).get("fields") or [{}])[0]
    except ValueError:
        return None
    if (row.get("code") or "SUCCESS").upper() != "SUCCESS":
        return str(row.get("message") or row.get("code"))
    return None


def _update_field_label(integration, access_token: str, field_id: str | int, new_label: str) -> str | None:
    """Update a contact field's label in Zoho CRM."""
    try:
        resp = requests.patch(
            _settings_url(integration, f"/{field_id}"),
            headers=_headers(access_token),
            params={"module": MODULE},
            json={"fields": [{"field_label": new_label}]},
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return str(exc)
    if resp.status_code in (200, 201):
        return None
    return f"HTTP {resp.status_code}: {resp.text[:300]}"


def _ensure_options(integration, access_token: str, field: dict, wanted: list[str]) -> list[str]:
    """Add any of `wanted` a picklist is missing. Returns error strings."""
    if field.get("data_type") not in _OPTION_TYPES or not wanted:
        return []
    existing = field.get("pick_list_values") or []
    known = set()
    for option in existing:
        known.add((option.get("display_value") or "").strip().lower())
        known.add((option.get("actual_value") or "").strip().lower())
    missing = [title for title in wanted if title.strip().lower() not in known]
    if not missing:
        return []
    values = [
        {key: option[key] for key in ("id", "display_value", "actual_value") if option.get(key)}
        for option in existing
    ]
    values.extend({"display_value": title, "actual_value": title} for title in missing)
    try:
        resp = requests.patch(
            _settings_url(integration, f"/{field.get('id')}"),
            headers=_headers(access_token),
            params={"module": MODULE},
            json={"fields": [{"pick_list_values": values}]},
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return [f"options {', '.join(missing)}: {exc}"]
    if resp.status_code in (200, 201):
        option_map = field.setdefault("pick_list_values", [])
        option_map.extend({"display_value": title, "actual_value": title} for title in missing)
        return []
    return [f"options {', '.join(missing)}: HTTP {resp.status_code}: {resp.text[:300]}"]


def _entry_for(field: dict) -> dict:
    return {
        "name": field.get("api_name") or "",
        "type": field.get("data_type") or "text",
        "length": field.get("length"),
        "options": {
            (option.get("display_value") or option.get("actual_value") or "").strip(): (
                option.get("actual_value") or option.get("display_value") or ""
            ).strip()
            for option in field.get("pick_list_values") or []
            if option.get("display_value") or option.get("actual_value")
        },
    }


# ---------------------------------------------------------------------------
# Provisioning
# ---------------------------------------------------------------------------

def ensure_contact_fields(integration, access_token: str) -> dict:
    """Make sure every event field exists on Zoho Contacts. Idempotent."""
    result: dict = {"field_map": {}, "created": [], "reused": [], "errors": []}
    fields, err = list_contact_fields(integration, access_token)
    if err:
        result["errors"].append(f"Could not list Zoho Contacts fields: {err}")
        return result

    created_any = False
    for spec in crm_fields.FIELD_SPECS:
        existing = _find_existing(fields, spec)
        if existing is None:
            create_err = _create_field(integration, access_token, spec)
            if create_err:
                result["errors"].append(f"{spec['label']}: {create_err}")
                continue
            created_any = True
            result["created"].append(spec["label"])
        else:
            if _label_of(existing) != spec["label"].strip().lower() and existing.get("id"):
                _update_field_label(integration, access_token, existing["id"], spec["label"])
                existing["field_label"] = spec["label"]
            result["reused"].append(spec["label"])

    if created_any:
        # Zoho picks the api_name of a new field, so read the list again.
        fields, err = list_contact_fields(integration, access_token)
        if err:
            result["errors"].append(f"Could not re-read Zoho Contacts fields: {err}")
            return result

    for spec in crm_fields.FIELD_SPECS:
        field = _find_existing(fields, spec)
        if field is None:
            continue
        result["errors"].extend(
            f"{spec['label']} {e}" for e in _ensure_options(integration, access_token, field, spec["options"])
        )
        if field.get("data_type") not in _SUPPORTED_TYPES:
            result["errors"].append(
                f"{spec['label']}: matched field {field.get('api_name')} is type "
                f"{field.get('data_type')}, which cannot hold this value - it will be skipped"
            )
            continue
        result["field_map"][spec["key"]] = _entry_for(field)
    return result


def provision(integration, access_token: str) -> dict:
    return crm_fields.run_provisioning(
        integration,
        CONFIG_KEY,
        lambda: ensure_contact_fields(integration, access_token),
        "Zoho CRM",
    )


def resolve_field_map(integration, access_token: str) -> dict:
    return crm_fields.resolve_field_map(
        integration,
        CONFIG_KEY,
        crm_fields.FIELD_KEYS,
        lambda: ensure_contact_fields(integration, access_token),
        "Zoho CRM",
    )


# ---------------------------------------------------------------------------
# Value mapping: lead -> Zoho
# ---------------------------------------------------------------------------

def _format(entry: dict, value):
    field_type = entry.get("type")
    if field_type in _OPTION_TYPES:
        titles = value if isinstance(value, list) else [value]
        options = entry.get("options") or {}
        picked = [options[title] for title in titles if title in options]
        if not picked:
            return None
        return picked[0] if field_type == "picklist" else picked
    if field_type in _TEXT_TYPES:
        if isinstance(value, list):
            value = ", ".join(value)
        default = _LARGE_TEXTAREA_LENGTH if field_type == "textarea" else _DEFAULT_TEXT_LENGTH
        return str(value)[: int(entry.get("length") or default)]
    return None


def custom_fields_for_lead(lead, field_map: dict) -> dict:
    """The Contacts record entries for our fields, keyed by Zoho api_name."""
    values = crm_fields.lead_field_values(lead)
    payload: dict = {}
    for key, entry in field_map.items():
        name = (entry or {}).get("name")
        if not name:
            continue
        if key == NEXT_FOLLOW_UP_DATE:
            if entry.get("type") == "datetime":
                formatted = crm_fields.follow_up_with_offset(lead)
            elif entry.get("type") == "date":
                formatted = crm_fields.follow_up_date_only(lead)
            else:
                formatted = _format(entry, values.get(key)) if values.get(key) else None
        elif key in values:
            formatted = _format(entry, values[key])
        else:
            continue
        if formatted not in (None, "", []):
            payload[name] = formatted
    return payload


def rejected_field_names(record: dict) -> set[str]:
    """api_names Zoho named in a per-record error, e.g. an INVALID_DATA picklist value."""
    details = record.get("details") or {}
    names = set()
    if isinstance(details, dict) and details.get("api_name"):
        names.add(str(details["api_name"]))
    return names


# ---------------------------------------------------------------------------
# Value mapping: Zoho -> lead
# ---------------------------------------------------------------------------

def field_names(field_map: dict) -> list[str]:
    """api_names of our fields, to request alongside the standard Contacts fields."""
    names: list[str] = []
    for key in crm_fields.FIELD_KEYS:
        name = (field_map.get(key) or {}).get("name")
        if name and name not in names:
            names.append(name)
    return names


def extract_custom_values(record: dict, field_map: dict) -> dict:
    """The event fields a Zoho contact carries, for crm_fields.apply_inbound_values."""

    def read(key: str):
        name = (field_map.get(key) or {}).get("name")
        return (record or {}).get(name) if name else None

    return crm_fields.extract_inbound(
        field_map, read, is_option=lambda entry: entry.get("type") in _OPTION_TYPES
    )
