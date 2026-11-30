"""
Salesforce Lead / Contact field provisioning for the event fields in
crm_fields.

A Pana lead can land in Salesforce as either object (a new one is created as a
Lead, an existing person may be a Contact), so every field is provisioned on
both. Provisioning describes each object, reuses a field that already has our
label (or an alias), creates the rest through the Tooling API, and stores the
resolved API name per object and logical field on Connection.config:

    Event Name                  Text(255)
    Event Lead Interest Level   Picklist
    Event Lead Tags             Picklist (Multi-Select)
    Event Notes                 Long Text Area
    Next Follow-up Date         Date/Time
    LinkedIn Profile            URL
    Pana Lead URL               URL

Lead Source is Salesforce's own Lead Source picklist on both objects, matched by
label. It is not restricted out of the box, so "Pana Outbound" is accepted
without changing its values.

A field created through the Tooling API is hidden from every profile -
administrators included - until field-level security grants it, and a hidden
field neither appears in a describe nor accepts a write. Provisioning therefore
grants read/edit on every field it creates (or finds hidden) through a "Pana
Events" permission set assigned to the connected user.

Creating fields needs the connected user to have "Customize Application".
Without it nothing is created, and pushes carry the standard fields only.
"""

from __future__ import annotations

import logging

import requests

from apps.integrations.services import crm_fields
from apps.integrations.services.attio_attributes import (
    EVENT_CONVERSATION_NOTES,
    EVENT_LEAD_INTEREST_LEVEL,
    EVENT_LEAD_TAGS,
    EVENT_NAME,
    LEAD_SOURCE,
    NEXT_FOLLOW_UP_DATE,
    PANA_LEAD_URL,
)

logger = logging.getLogger(__name__)

CONFIG_KEY = "salesforce_fields"
OBJECTS = ("Lead", "Contact")

PERMISSION_SET_NAME = "Pana_Events"
PERMISSION_SET_LABEL = "Pana Outbound"

# API name of each field we create. Lead Source normally resolves to the
# standard LeadSource picklist; ours is only created if that is missing.
API_NAMES = {
    LEAD_SOURCE: "Pana_Lead_Source__c",
    EVENT_NAME: "Event_Name__c",
    EVENT_LEAD_INTEREST_LEVEL: "Event_Lead_Interest_Level__c",
    EVENT_LEAD_TAGS: "Event_Lead_Tags__c",
    EVENT_CONVERSATION_NOTES: "Event_Notes__c",
    NEXT_FOLLOW_UP_DATE: "Next_Follow_up_Date__c",
    crm_fields.LINKEDIN_PROFILE: "LinkedIn_Profile__c",
    PANA_LEAD_URL: "Pana_Lead_URL__c",
}
# Field names an existing org may already use for the same data.
EXTRA_API_NAMES = {
    LEAD_SOURCE: ["LeadSource"],
    crm_fields.LINKEDIN_PROFILE: ["LinkedIn_URL__c"],
    EVENT_CONVERSATION_NOTES: ["Event_Conversation_Notes__c"],
}

_TEXT_TYPES = {"string", "textarea", "url", "email", "phone"}
_OPTION_TYPES = {"picklist", "multipicklist"}
_SUPPORTED_TYPES = _TEXT_TYPES | _OPTION_TYPES | {"datetime", "date"}

_TEXT_LENGTH = 255
_LONG_TEXT_LENGTH = 32_768

_TIMEOUT = 30


def map_key(sf_object: str, key: str) -> str:
    return f"{sf_object}.{key}"


REQUIRED_KEYS = [map_key(sf_object, key) for sf_object in OBJECTS for key in crm_fields.FIELD_KEYS]


def _headers(access_token: str) -> dict:
    return {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}


def _base(integration) -> str:
    from apps.integrations.services.salesforce_service import _api_base

    return _api_base(integration)


def _error_codes(resp) -> set[str]:
    try:
        body = resp.json()
    except ValueError:
        return set()
    rows = body if isinstance(body, list) else [body]
    return {str(row.get("errorCode") or "") for row in rows if isinstance(row, dict)}


def soql_literal(value: str) -> str:
    """A string for a SOQL WHERE clause, quoted and escaped."""
    return "'" + (value or "").replace("\\", "\\\\").replace("'", "\\'") + "'"


# ---------------------------------------------------------------------------
# Salesforce API helpers
# ---------------------------------------------------------------------------

def describe_fields(integration, access_token: str, sf_object: str) -> tuple[list[dict], str | None]:
    try:
        resp = requests.get(
            f"{_base(integration)}/sobjects/{sf_object}/describe",
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return [], str(exc)
    if resp.status_code != 200:
        return [], f"HTTP {resp.status_code}: {resp.text[:300]}"
    try:
        return (resp.json() or {}).get("fields") or [], None
    except ValueError:
        return [], "Salesforce returned an unreadable describe"


def _find_existing(fields: list[dict], spec: dict) -> dict | None:
    live = [field for field in fields if field.get("updateable") and field.get("createable")]
    names = [API_NAMES[spec["key"]], *EXTRA_API_NAMES.get(spec["key"], [])]
    for name in names:
        for field in live:
            if (field.get("name") or "").lower() == name.lower():
                return field
    for label in crm_fields.labels_for(spec):
        for field in live:
            if (field.get("label") or "").strip().lower() == label:
                return field
    return None


def _value_set(titles: list[str]) -> dict:
    return {
        "restricted": False,
        "valueSetDefinition": {
            "sorted": False,
            "value": [{"fullName": title, "default": False, "label": title} for title in titles],
        },
    }


def _field_metadata(spec: dict) -> dict:
    metadata: dict = {"label": spec["label"], "description": spec["description"]}
    kind = spec["kind"]
    if kind == crm_fields.TEXT:
        metadata.update(type="Text", length=_TEXT_LENGTH)
    elif kind == crm_fields.URL:
        metadata.update(type="Url")
    elif kind == crm_fields.LONG_TEXT:
        metadata.update(type="LongTextArea", length=_LONG_TEXT_LENGTH, visibleLines=5)
    elif kind == crm_fields.DATETIME:
        metadata.update(type="DateTime")
    elif kind == crm_fields.SELECT:
        metadata.update(type="Picklist", valueSet=_value_set(spec["options"]))
    else:
        metadata.update(type="MultiselectPicklist", visibleLines=4, valueSet=_value_set(spec["options"]))
    return metadata


def _create_field(integration, access_token: str, sf_object: str, spec: dict) -> tuple[bool, str | None]:
    """
    Create one custom field. Returns (exists_now, error). A duplicate means the
    field is already there but hidden by field-level security, which the
    permission set grant below makes visible.
    """
    api_name = API_NAMES[spec["key"]]
    try:
        resp = requests.post(
            f"{_base(integration)}/tooling/sobjects/CustomField",
            headers=_headers(access_token),
            json={"FullName": f"{sf_object}.{api_name}", "Metadata": _field_metadata(spec)},
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return False, str(exc)
    if resp.status_code in (200, 201):
        return True, None
    if {"DUPLICATE_DEVELOPER_NAME", "DUPLICATE_VALUE"} & _error_codes(resp) or "duplicate" in resp.text.lower():
        return True, None
    return False, f"HTTP {resp.status_code}: {resp.text[:300]}"


def _query_id(integration, access_token: str, soql: str) -> str | None:
    try:
        resp = requests.get(
            f"{_base(integration)}/query/",
            headers=_headers(access_token),
            params={"q": soql},
            timeout=_TIMEOUT,
        )
        if resp.status_code == 200:
            records = (resp.json() or {}).get("records") or []
            if records:
                return records[0].get("Id")
    except (requests.RequestException, ValueError) as exc:
        logger.warning("Salesforce query failed: %s", exc)
    return None


def _insert(integration, access_token: str, sobject: str, body: dict) -> tuple[str | None, str | None]:
    """Insert one record. A duplicate counts as success with no id."""
    try:
        resp = requests.post(
            f"{_base(integration)}/sobjects/{sobject}",
            headers=_headers(access_token),
            json=body,
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return None, str(exc)
    if resp.status_code in (200, 201):
        try:
            return (resp.json() or {}).get("id"), None
        except ValueError:
            return None, None
    if "DUPLICATE_VALUE" in _error_codes(resp) or "duplicate" in resp.text.lower():
        return None, None
    return None, f"HTTP {resp.status_code}: {resp.text[:300]}"


def _connected_user_id(integration, access_token: str) -> str:
    user_id = (getattr(integration, "salesforce_user_id", "") or "").strip()
    if user_id:
        return user_id
    instance_url = (getattr(integration, "instance_url", "") or "").rstrip("/")
    try:
        resp = requests.get(
            f"{instance_url}/services/oauth2/userinfo",
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
        if resp.status_code == 200:
            return str((resp.json() or {}).get("user_id") or "")
    except (requests.RequestException, ValueError) as exc:
        logger.warning("Could not read the Salesforce user id: %s", exc)
    return ""


def grant_field_access(integration, access_token: str, field_names: list[str]) -> list[str]:
    """
    Give the connected user read/edit on `field_names` ("Lead.Event_Name__c")
    through the Pana Outbound permission set. Returns error strings.
    """
    if not field_names:
        return []
    errors: list[str] = []
    permission_set_id = _query_id(
        integration,
        access_token,
        f"SELECT Id FROM PermissionSet WHERE Name = {soql_literal(PERMISSION_SET_NAME)}",
    )
    if not permission_set_id:
        permission_set_id, err = _insert(
            integration,
            access_token,
            "PermissionSet",
            {"Name": PERMISSION_SET_NAME, "Label": PERMISSION_SET_LABEL},
        )
        if err or not permission_set_id:
            return [f"Permission set: {err or 'could not create it'}"]

    for field_name in field_names:
        sf_object = field_name.split(".", 1)[0]
        _, err = _insert(
            integration,
            access_token,
            "FieldPermissions",
            {
                "ParentId": permission_set_id,
                "SobjectType": sf_object,
                "Field": field_name,
                "PermissionsRead": True,
                "PermissionsEdit": True,
            },
        )
        if err:
            errors.append(f"Field access for {field_name}: {err}")

    user_id = _connected_user_id(integration, access_token)
    if not user_id:
        errors.append("Could not find the connected Salesforce user to grant field access to")
        return errors
    _, err = _insert(
        integration,
        access_token,
        "PermissionSetAssignment",
        {"PermissionSetId": permission_set_id, "AssigneeId": user_id},
    )
    if err:
        errors.append(f"Permission set assignment: {err}")
    return errors


def _entry_for(field: dict) -> dict:
    return {
        "name": field.get("name") or "",
        "type": field.get("type") or "string",
        "length": field.get("length"),
        "restricted": bool(field.get("restrictedPicklist")),
        "options": {
            (value.get("label") or value.get("value") or "").strip(): (value.get("value") or "").strip()
            for value in field.get("picklistValues") or []
            if value.get("active", True) and value.get("value")
        },
    }


# ---------------------------------------------------------------------------
# Provisioning
# ---------------------------------------------------------------------------

def ensure_fields(integration, access_token: str) -> dict:
    """Make sure every event field exists on Salesforce Leads and Contacts. Idempotent."""
    result: dict = {"field_map": {}, "created": [], "reused": [], "errors": []}
    described: dict[str, list[dict]] = {}
    for sf_object in OBJECTS:
        fields, err = describe_fields(integration, access_token, sf_object)
        if err:
            result["errors"].append(f"Could not describe Salesforce {sf_object}: {err}")
            continue
        described[sf_object] = fields

    to_grant: list[str] = []
    for sf_object, fields in described.items():
        for spec in crm_fields.FIELD_SPECS:
            if _find_existing(fields, spec) is not None:
                result["reused"].append(f"{sf_object} {spec['label']}")
                continue
            exists, err = _create_field(integration, access_token, sf_object, spec)
            if not exists:
                result["errors"].append(f"{sf_object} {spec['label']}: {err}")
                continue
            to_grant.append(f"{sf_object}.{API_NAMES[spec['key']]}")
            result["created"].append(f"{sf_object} {spec['label']}")

    if to_grant:
        result["errors"].extend(grant_field_access(integration, access_token, to_grant))
        # Granted fields only show up in a describe from now on.
        for sf_object in list(described):
            fields, err = describe_fields(integration, access_token, sf_object)
            if err:
                result["errors"].append(f"Could not re-describe Salesforce {sf_object}: {err}")
                continue
            described[sf_object] = fields

    for sf_object, fields in described.items():
        for spec in crm_fields.FIELD_SPECS:
            field = _find_existing(fields, spec)
            if field is None:
                continue
            if field.get("type") not in _SUPPORTED_TYPES:
                result["errors"].append(
                    f"{sf_object} {spec['label']}: matched field {field.get('name')} is type "
                    f"{field.get('type')}, which cannot hold this value - it will be skipped"
                )
                continue
            result["field_map"][map_key(sf_object, spec["key"])] = _entry_for(field)
    return result


def provision(integration, access_token: str) -> dict:
    return crm_fields.run_provisioning(
        integration, CONFIG_KEY, lambda: ensure_fields(integration, access_token), "Salesforce"
    )


def resolve_field_map(integration, access_token: str) -> dict:
    return crm_fields.resolve_field_map(
        integration,
        CONFIG_KEY,
        REQUIRED_KEYS,
        lambda: ensure_fields(integration, access_token),
        "Salesforce",
    )


# ---------------------------------------------------------------------------
# Value mapping: lead -> Salesforce
# ---------------------------------------------------------------------------

def _format(entry: dict, value):
    field_type = entry.get("type")
    if field_type in _OPTION_TYPES:
        titles = value if isinstance(value, list) else [value]
        options = entry.get("options") or {}
        picked = []
        for title in titles:
            if title in options:
                picked.append(options[title])
            elif not entry.get("restricted"):
                # An unrestricted picklist takes a value it does not list.
                picked.append(title)
        if not picked:
            return None
        return picked[0] if field_type == "picklist" else ";".join(picked)
    if field_type in _TEXT_TYPES:
        if isinstance(value, list):
            value = ", ".join(value)
        return str(value)[: int(entry.get("length") or _TEXT_LENGTH)]
    if field_type == "datetime":
        return value if isinstance(value, str) else None
    return None


def custom_fields_for_lead(lead, field_map: dict, sf_object: str) -> dict:
    """The record entries for our fields on `sf_object`, keyed by API name."""
    values = crm_fields.lead_field_values(lead)
    payload: dict = {}
    for key in crm_fields.FIELD_KEYS:
        entry = field_map.get(map_key(sf_object, key)) or {}
        name = entry.get("name")
        if not name:
            continue
        if key == NEXT_FOLLOW_UP_DATE and entry.get("type") == "date":
            formatted = crm_fields.follow_up_date_only(lead) or None
        elif key not in values:
            continue
        else:
            formatted = _format(entry, values[key])
        if formatted not in (None, ""):
            payload[name] = formatted
    return payload


def rejected_field_names(resp) -> set[str]:
    """Field names Salesforce blamed in a 400 response."""
    try:
        body = resp.json()
    except ValueError:
        return set()
    rows = body if isinstance(body, list) else [body]
    names: set[str] = set()
    for row in rows:
        if isinstance(row, dict):
            names.update(str(name) for name in row.get("fields") or [])
    return names


# ---------------------------------------------------------------------------
# Value mapping: Salesforce -> lead
# ---------------------------------------------------------------------------

def field_names(field_map: dict, sf_object: str) -> list[str]:
    """API names of our fields on `sf_object`, to add to a SOQL SELECT or a record GET."""
    names: list[str] = []
    for key in crm_fields.FIELD_KEYS:
        name = (field_map.get(map_key(sf_object, key)) or {}).get("name")
        if name and name not in names:
            names.append(name)
    return names


def object_of(record: dict) -> str:
    """'Lead' or 'Contact' for a SOQL / REST record (attributes.type, else its Id prefix)."""
    sf_type = ((record or {}).get("attributes") or {}).get("type")
    if sf_type in OBJECTS:
        return sf_type
    return "Lead" if str((record or {}).get("Id") or "").startswith("00Q") else "Contact"


def extract_custom_values(record: dict, field_map: dict, sf_object: str | None = None) -> dict:
    """The event fields a Salesforce record carries, for crm_fields.apply_inbound_values."""
    sf_object = sf_object or object_of(record)

    def entry_for(key: str) -> dict:
        return field_map.get(map_key(sf_object, key)) or {}

    def read(key: str):
        name = entry_for(key).get("name")
        return (record or {}).get(name) if name else None

    per_object = {key: entry_for(key) for key in crm_fields.FIELD_KEYS}
    return crm_fields.extract_inbound(
        per_object,
        read,
        is_option=lambda entry: entry.get("type") in _OPTION_TYPES,
        separator=";",
    )
