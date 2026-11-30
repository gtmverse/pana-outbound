"""
Pipedrive person field provisioning for the event fields in crm_fields.

Pipedrive keys a custom field by a 40-character hash, and a person payload
writes the field under that key. Provisioning lists every person field, reuses
one that already has our label (or an alias), creates the rest, and stores the
resolved key per logical field on Connection.config.

    Lead Source / Event Name / LinkedIn Profile / Pana Lead URL   varchar
    Event Notes                                                    text
    Event Lead Interest Level                                      enum
    Event Lead Tags                                                set
    Next Follow-up Date                                            date

Pipedrive has no date-and-time field type, so Next Follow-up Date carries the
day only. Job Title is matched too: newer Pipedrive accounts have a built-in
"Job title" person field, older ones get a "Job Title" field created.

Creating fields needs the "contact-fields:full" (or admin) scope on the Pipedrive
app. Without it nothing is created, and pushes carry the standard fields only.
"""

from __future__ import annotations

import logging

import requests

from apps.integrations.services import crm_fields
from apps.integrations.services.attio_attributes import NEXT_FOLLOW_UP_DATE

logger = logging.getLogger(__name__)

CONFIG_KEY = "pipedrive_person_fields"

JOB_TITLE = "job_title"

_KIND_TO_TYPE = {
    crm_fields.TEXT: "varchar",
    crm_fields.URL: "varchar",
    crm_fields.LONG_TEXT: "text",
    crm_fields.SELECT: "enum",
    crm_fields.MULTISELECT: "set",
    crm_fields.DATETIME: "date",
}

SPECS: list[dict] = [
    *crm_fields.FIELD_SPECS,
    {
        "key": JOB_TITLE,
        "label": "Job Title",
        "description": "The person's job title.",
        "kind": crm_fields.TEXT,
        "options": [],
        "aliases": [],
        # Pipedrive's own field, when the account has it.
        "system_key": "job_title",
    },
]
FIELD_KEYS = [spec["key"] for spec in SPECS]

_TEXT_TYPES = {"varchar", "varchar_auto", "text"}
_OPTION_TYPES = {"enum", "set"}
_SUPPORTED_TYPES = _TEXT_TYPES | _OPTION_TYPES | {"date"}
# varchar holds 255 characters; a long text field far more.
_MAX_VARCHAR = 255
_MAX_TEXT = 65_000

_TIMEOUT = 20
_PAGE_LIMIT = 500


def _headers(access_token: str) -> dict:
    return {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}


def _base(integration) -> str:
    from apps.integrations.services.pipedrive_service import _api_base

    return _api_base(integration)


# ---------------------------------------------------------------------------
# Pipedrive API helpers
# ---------------------------------------------------------------------------

def list_person_fields(integration, access_token: str) -> tuple[list[dict], str | None]:
    fields: list[dict] = []
    start = 0
    try:
        while True:
            resp = requests.get(
                f"{_base(integration)}/personFields",
                headers=_headers(access_token),
                params={"start": start, "limit": _PAGE_LIMIT},
                timeout=_TIMEOUT,
            )
            if resp.status_code != 200:
                return [], f"HTTP {resp.status_code}: {resp.text[:300]}"
            body = resp.json() or {}
            fields.extend(body.get("data") or [])
            pagination = (body.get("additional_data") or {}).get("pagination") or {}
            if not pagination.get("more_items_in_collection"):
                return fields, None
            start = pagination.get("next_start") or start + _PAGE_LIMIT
    except (requests.RequestException, ValueError) as exc:
        return [], str(exc)


def _find_existing(fields: list[dict], spec: dict) -> dict | None:
    system_key = spec.get("system_key")
    if system_key:
        for field in fields:
            if field.get("key") == system_key:
                return field
    wanted = crm_fields.labels_for(spec)
    for label in wanted:
        for field in fields:
            if (field.get("name") or "").strip().lower() == label:
                return field
    return None


def _create_field(integration, access_token: str, spec: dict) -> tuple[dict | None, str | None]:
    field_type = _KIND_TO_TYPE[spec["kind"]]
    payload: dict = {"name": spec["label"], "field_type": field_type}
    if field_type in _OPTION_TYPES:
        payload["options"] = [{"label": title} for title in spec["options"]]
    try:
        resp = requests.post(
            f"{_base(integration)}/personFields",
            headers=_headers(access_token),
            json=payload,
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return None, str(exc)
    if resp.status_code in (200, 201):
        return (resp.json() or {}).get("data") or None, None
    return None, f"HTTP {resp.status_code}: {resp.text[:300]}"


def _update_field_name(integration, access_token: str, field_id: int | str, new_name: str) -> tuple[dict | None, str | None]:
    """Update a person field's name/label in Pipedrive."""
    try:
        resp = requests.put(
            f"{_base(integration)}/personFields/{field_id}",
            headers=_headers(access_token),
            json={"name": new_name},
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return None, str(exc)
    if resp.status_code == 200:
        return (resp.json() or {}).get("data") or None, None
    return None, f"HTTP {resp.status_code}: {resp.text[:300]}"


def _ensure_options(integration, access_token: str, field: dict, wanted: list[str]) -> tuple[dict, list[str]]:
    """
    Add any of `wanted` an enum/set field is missing. Pipedrive replaces the
    whole option list, so the existing options go back with their ids.
    """
    if field.get("field_type") not in _OPTION_TYPES or not wanted:
        return field, []
    existing = field.get("options") or []
    known = {(option.get("label") or "").strip().lower() for option in existing}
    missing = [title for title in wanted if title.strip().lower() not in known]
    if not missing:
        return field, []
    options = [{"id": option.get("id"), "label": option.get("label")} for option in existing]
    options.extend({"label": title} for title in missing)
    try:
        resp = requests.put(
            f"{_base(integration)}/personFields/{field.get('id')}",
            headers=_headers(access_token),
            json={"options": options},
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return field, [f"options {', '.join(missing)}: {exc}"]
    if resp.status_code == 200:
        return (resp.json() or {}).get("data") or field, []
    return field, [f"options {', '.join(missing)}: HTTP {resp.status_code}: {resp.text[:300]}"]


def _entry_for(field: dict) -> dict:
    return {
        "key": field.get("key") or "",
        "id": field.get("id"),
        "type": field.get("field_type") or "varchar",
        "options": {
            (option.get("label") or "").strip(): option.get("id")
            for option in field.get("options") or []
            if option.get("label") and option.get("id") is not None
        },
    }


# ---------------------------------------------------------------------------
# Provisioning
# ---------------------------------------------------------------------------

def ensure_person_fields(integration, access_token: str) -> dict:
    """Make sure every event field exists on Pipedrive persons. Idempotent."""
    result: dict = {"field_map": {}, "created": [], "reused": [], "errors": []}
    fields, err = list_person_fields(integration, access_token)
    if err:
        # Without the list there is no telling what exists; creating blind
        # would duplicate a field the account already has.
        result["errors"].append(f"Could not list Pipedrive person fields: {err}")
        return result

    for spec in SPECS:
        field = _find_existing(fields, spec)
        if field is None:
            created, create_err = _create_field(integration, access_token, spec)
            if created is None:
                result["errors"].append(f"{spec['label']}: {create_err or 'create failed'}")
                continue
            fields.append(created)
            field = created
            result["created"].append(spec["label"])
        else:
            existing_name = (field.get("name") or "").strip()
            if existing_name and existing_name.lower() != spec["label"].strip().lower() and field.get("id"):
                updated, update_err = _update_field_name(integration, access_token, field["id"], spec["label"])
                if updated:
                    field["name"] = spec["label"]
                    logger.info("Updated Pipedrive field %s name from %r to %r", field.get("id"), existing_name, spec["label"])
                elif update_err:
                    logger.warning("Could not update Pipedrive field %s name: %s", field.get("id"), update_err)
            result["reused"].append(spec["label"])

        field, option_errors = _ensure_options(integration, access_token, field, spec["options"])
        result["errors"].extend(f"{spec['label']} {e}" for e in option_errors)

        if field.get("field_type") not in _SUPPORTED_TYPES:
            result["errors"].append(
                f"{spec['label']}: matched field is type {field.get('field_type')}, "
                "which cannot hold this value - it will be skipped"
            )
            continue
        result["field_map"][spec["key"]] = _entry_for(field)
    return result


def provision(integration, access_token: str) -> dict:
    """Run provisioning now and store the result (used on connect)."""
    return crm_fields.run_provisioning(
        integration,
        CONFIG_KEY,
        lambda: ensure_person_fields(integration, access_token),
        "Pipedrive",
    )


def resolve_field_map(integration, access_token: str) -> dict:
    return crm_fields.resolve_field_map(
        integration,
        CONFIG_KEY,
        FIELD_KEYS,
        lambda: ensure_person_fields(integration, access_token),
        "Pipedrive",
    )


# ---------------------------------------------------------------------------
# Value mapping: lead -> Pipedrive
# ---------------------------------------------------------------------------

def _format(entry: dict, value):
    field_type = entry.get("type")
    if field_type in _OPTION_TYPES:
        titles = value if isinstance(value, list) else [value]
        options = entry.get("options") or {}
        ids = [options[title] for title in titles if title in options]
        if not ids:
            return None
        return ids[0] if field_type == "enum" else ",".join(str(option_id) for option_id in ids)
    if field_type in _TEXT_TYPES:
        if isinstance(value, list):
            value = ", ".join(value)
        limit = _MAX_TEXT if field_type == "text" else _MAX_VARCHAR
        return str(value)[:limit]
    return None


def custom_fields_for_lead(lead, field_map: dict) -> dict:
    """The person payload entries for our fields, keyed by Pipedrive field key."""
    values = crm_fields.lead_field_values(lead)
    job_title = (getattr(lead, "job_title", None) or "").strip()
    if job_title:
        values[JOB_TITLE] = job_title

    payload: dict = {}
    for key, entry in field_map.items():
        field_key = (entry or {}).get("key")
        if not field_key:
            continue
        if key == NEXT_FOLLOW_UP_DATE and entry.get("type") == "date":
            formatted = crm_fields.follow_up_date_only(lead) or None
        elif key not in values or entry.get("type") == "date":
            continue
        else:
            formatted = _format(entry, values[key])
        if formatted not in (None, ""):
            payload[field_key] = formatted
    return payload


# ---------------------------------------------------------------------------
# Value mapping: Pipedrive -> lead
# ---------------------------------------------------------------------------

def _record_value(record: dict, field_key: str):
    """
    A custom field's value from a person. The API and v1 webhooks put it at
    the top level under its key; v2 webhooks nest it under "custom_fields"
    as {"type": ..., "value" | "id" | "values": ...}.
    """
    if field_key in record:
        value = record[field_key]
    else:
        nested = record.get("custom_fields") or {}
        if not isinstance(nested, dict) or field_key not in nested:
            return None
        value = nested[field_key]
    if isinstance(value, dict):
        if isinstance(value.get("values"), list):
            return [item.get("id") if isinstance(item, dict) else item for item in value["values"]]
        for key in ("id", "value"):
            if key in value:
                return value[key]
        return None
    return value


def extract_custom_values(record: dict, field_map: dict) -> dict:
    """
    The event fields and job title a Pipedrive person carries, for
    crm_fields.apply_inbound_values. The job title lives in Pipedrive's own
    "job_title" field or in the one provisioning created.
    """

    def read(key: str):
        field_key = (field_map.get(key) or {}).get("key")
        return _record_value(record or {}, field_key) if field_key else None

    custom = crm_fields.extract_inbound(
        field_map, read, is_option=lambda entry: entry.get("type") in _OPTION_TYPES
    )
    job_title_key = (field_map.get(JOB_TITLE) or {}).get("key") or JOB_TITLE
    job_title = _record_value(record or {}, job_title_key)
    custom[crm_fields.INBOUND_JOB_TITLE] = str(job_title or "").strip()
    return custom
