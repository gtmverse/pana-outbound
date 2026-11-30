"""
Microsoft Dynamics 365 contact attribute provisioning for the event fields in
crm_fields.

Provisioning reads the contact entity's attributes (and the options of its
choice columns), reuses one that already has our display name (or an alias),
creates the rest, and stores the resolved logical name per logical field on
Connection.config:

    Event Name / Lead Source                  String
    LinkedIn Profile / Pana Lead URL          String (Url format)
    Event Notes                               Memo
    Event Lead Interest Level                 Choice
    Event Lead Tags                           Choices (multi-select)
    Next Follow-up Date                       Date and time

A custom column's schema name must carry the customization prefix of the
publisher it belongs to; new columns go to the Default solution, so its
publisher's prefix is read rather than assumed to be "new". Created columns
are published so they show in the app straight away.

Creating columns needs a Dynamics security role with customization rights
(System Customizer or System Administrator) for the connecting user. Without
it nothing is created, and pushes carry the standard fields only.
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

CONFIG_KEY = "dynamics_contact_fields"
ENTITY = "contact"
API_VERSION = "v9.2"
LANGUAGE_CODE = 1033
DEFAULT_PREFIX = "new"

# Schema name of each column we create, after the publisher prefix.
SCHEMA_SUFFIX = {
    LEAD_SOURCE: "PanaLeadSource",
    EVENT_NAME: "PanaEventName",
    EVENT_LEAD_INTEREST_LEVEL: "PanaInterestLevel",
    EVENT_LEAD_TAGS: "PanaLeadTags",
    EVENT_CONVERSATION_NOTES: "PanaEventNotes",
    NEXT_FOLLOW_UP_DATE: "PanaNextFollowUp",
    crm_fields.LINKEDIN_PROFILE: "PanaLinkedInProfile",
    PANA_LEAD_URL: "PanaLeadUrl",
}

EXTRA_SCHEMA_SUFFIX = {
    EVENT_CONVERSATION_NOTES: ["PanaConversationNotes"],
}

STRING = "StringType"
MEMO = "MemoType"
PICKLIST = "PicklistType"
MULTISELECT = "MultiSelectPicklistType"
DATETIME = "DateTimeType"

_OPTION_TYPES = {PICKLIST, MULTISELECT}
_TEXT_TYPES = {STRING, MEMO}
_SUPPORTED_TYPES = _TEXT_TYPES | _OPTION_TYPES | {DATETIME}

_STRING_LENGTH = 255
_URL_LENGTH = 500
_MEMO_LENGTH = 100_000

_TIMEOUT = 30


def _headers(access_token: str) -> dict:
    return {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
        "Content-Type": "application/json",
        "OData-MaxVersion": "4.0",
        "OData-Version": "4.0",
    }


def _api(integration) -> str:
    resource_url = (getattr(integration, "resource_url", "") or "").strip().rstrip("/")
    return f"{resource_url}/api/data/{API_VERSION}"


def _attributes_url(integration, cast: str = "") -> str:
    url = f"{_api(integration)}/EntityDefinitions(LogicalName='{ENTITY}')/Attributes"
    return f"{url}/Microsoft.Dynamics.CRM.{cast}" if cast else url


def _label(text: str) -> dict:
    return {
        "@odata.type": "Microsoft.Dynamics.CRM.Label",
        "LocalizedLabels": [
            {
                "@odata.type": "Microsoft.Dynamics.CRM.LocalizedLabel",
                "Label": text,
                "LanguageCode": LANGUAGE_CODE,
            }
        ],
    }


def _label_text(label: dict | None) -> str:
    label = label or {}
    localized = label.get("UserLocalizedLabel") or {}
    if localized.get("Label"):
        return str(localized["Label"]).strip()
    for entry in label.get("LocalizedLabels") or []:
        if entry.get("Label"):
            return str(entry["Label"]).strip()
    return ""


def _get(integration, access_token: str, url: str, params: dict | None = None) -> tuple[list, str | None]:
    try:
        resp = requests.get(url, headers=_headers(access_token), params=params, timeout=_TIMEOUT)
    except requests.RequestException as exc:
        return [], str(exc)
    if resp.status_code != 200:
        return [], f"HTTP {resp.status_code}: {resp.text[:300]}"
    try:
        return (resp.json() or {}).get("value") or [], None
    except ValueError:
        return [], "Dynamics returned an unreadable response"


# ---------------------------------------------------------------------------
# Dynamics metadata helpers
# ---------------------------------------------------------------------------

def list_contact_attributes(integration, access_token: str) -> tuple[list[dict], str | None]:
    """
    Every contact attribute, each with "type", "label", and - for choice
    columns - "options" {label: value}, and for text columns "max_length".
    """
    attributes, err = _get(
        integration,
        access_token,
        _attributes_url(integration),
        {"$select": "LogicalName,SchemaName,DisplayName,AttributeTypeName,IsValidForUpdate"},
    )
    if err:
        return [], err

    extras: dict[str, dict] = {}
    for cast in ("PicklistAttributeMetadata", "MultiSelectPicklistAttributeMetadata"):
        rows, cast_err = _get(
            integration,
            access_token,
            _attributes_url(integration, cast),
            {"$select": "LogicalName", "$expand": "OptionSet($select=Options)"},
        )
        if cast_err:
            logger.warning("Could not read Dynamics %s options: %s", cast, cast_err)
        for row in rows:
            options = {}
            for option in ((row.get("OptionSet") or {}).get("Options") or []):
                text = _label_text(option.get("Label"))
                if text and option.get("Value") is not None:
                    options[text] = option["Value"]
            extras.setdefault(row.get("LogicalName"), {})["options"] = options
    for cast in ("StringAttributeMetadata", "MemoAttributeMetadata"):
        rows, cast_err = _get(
            integration,
            access_token,
            _attributes_url(integration, cast),
            {"$select": "LogicalName,MaxLength"},
        )
        if cast_err:
            logger.warning("Could not read Dynamics %s lengths: %s", cast, cast_err)
        for row in rows:
            extras.setdefault(row.get("LogicalName"), {})["max_length"] = row.get("MaxLength")

    out = []
    for attribute in attributes:
        name = attribute.get("LogicalName")
        out.append(
            {
                "name": name,
                "label": _label_text(attribute.get("DisplayName")),
                "type": (attribute.get("AttributeTypeName") or {}).get("Value") or "",
                "writable": attribute.get("IsValidForUpdate") is not False,
                **extras.get(name, {}),
            }
        )
    return out, None


def publisher_prefix(integration, access_token: str) -> str:
    """Customization prefix of the Default solution's publisher."""
    rows, err = _get(
        integration,
        access_token,
        f"{_api(integration)}/solutions",
        {
            "$select": "uniquename",
            "$filter": "uniquename eq 'Default'",
            "$expand": "publisherid($select=customizationprefix)",
        },
    )
    if err or not rows:
        return DEFAULT_PREFIX
    prefix = ((rows[0].get("publisherid") or {}).get("customizationprefix") or "").strip()
    return prefix or DEFAULT_PREFIX


def _find_existing(attributes: list[dict], spec: dict, prefix: str) -> dict | None:
    live = [attribute for attribute in attributes if attribute.get("writable")]
    suffixes = [SCHEMA_SUFFIX[spec['key']], *EXTRA_SCHEMA_SUFFIX.get(spec['key'], [])]
    for suffix in suffixes:
        ours = f"{prefix}_{suffix}".lower()
        for attribute in live:
            if attribute.get("name") == ours:
                return attribute
    for label in crm_fields.labels_for(spec):
        for attribute in live:
            if (attribute.get("label") or "").lower() == label:
                return attribute
    return None


def _create_body(spec: dict, prefix: str) -> dict:
    body: dict = {
        "SchemaName": f"{prefix}_{SCHEMA_SUFFIX[spec['key']]}",
        "RequiredLevel": {"Value": "None"},
        "DisplayName": _label(spec["label"]),
        "Description": _label(spec["description"]),
    }
    kind = spec["kind"]
    if kind in (crm_fields.TEXT, crm_fields.URL):
        body["@odata.type"] = "Microsoft.Dynamics.CRM.StringAttributeMetadata"
        body["MaxLength"] = _URL_LENGTH if kind == crm_fields.URL else _STRING_LENGTH
        body["FormatName"] = {"Value": "Url" if kind == crm_fields.URL else "Text"}
    elif kind == crm_fields.LONG_TEXT:
        body["@odata.type"] = "Microsoft.Dynamics.CRM.MemoAttributeMetadata"
        body["MaxLength"] = _MEMO_LENGTH
        body["Format"] = "TextArea"
    elif kind == crm_fields.DATETIME:
        body["@odata.type"] = "Microsoft.Dynamics.CRM.DateTimeAttributeMetadata"
        body["Format"] = "DateAndTime"
    else:
        multi = kind == crm_fields.MULTISELECT
        body["@odata.type"] = (
            "Microsoft.Dynamics.CRM.MultiSelectPicklistAttributeMetadata"
            if multi
            else "Microsoft.Dynamics.CRM.PicklistAttributeMetadata"
        )
        body["OptionSet"] = {
            "@odata.type": "Microsoft.Dynamics.CRM.OptionSetMetadata",
            "IsGlobal": False,
            "OptionSetType": "MultiSelect" if multi else "Picklist",
            "Options": [{"Label": _label(title)} for title in spec["options"]],
        }
    return body


def _create_attribute(integration, access_token: str, spec: dict, prefix: str) -> str | None:
    try:
        resp = requests.post(
            _attributes_url(integration),
            headers=_headers(access_token),
            json=_create_body(spec, prefix),
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return str(exc)
    if resp.status_code in (200, 201, 204):
        return None
    return f"HTTP {resp.status_code}: {resp.text[:300]}"


def _insert_option(integration, access_token: str, attribute_name: str, title: str) -> str | None:
    try:
        resp = requests.post(
            f"{_api(integration)}/InsertOptionValue",
            headers=_headers(access_token),
            json={
                "EntityLogicalName": ENTITY,
                "AttributeLogicalName": attribute_name,
                "Label": _label(title),
            },
            timeout=_TIMEOUT,
        )
    except requests.RequestException as exc:
        return str(exc)
    if resp.status_code in (200, 201, 204):
        return None
    return f"HTTP {resp.status_code}: {resp.text[:300]}"


def _publish(integration, access_token: str) -> str | None:
    try:
        resp = requests.post(
            f"{_api(integration)}/PublishXml",
            headers=_headers(access_token),
            json={
                "ParameterXml": (
                    f"<importexportxml><entities><entity>{ENTITY}</entity></entities></importexportxml>"
                )
            },
            timeout=60,
        )
    except requests.RequestException as exc:
        return str(exc)
    if resp.status_code in (200, 204):
        return None
    return f"HTTP {resp.status_code}: {resp.text[:300]}"


def _entry_for(attribute: dict) -> dict:
    return {
        "name": attribute.get("name") or "",
        "type": attribute.get("type") or STRING,
        "max_length": attribute.get("max_length"),
        "options": dict(attribute.get("options") or {}),
    }


# ---------------------------------------------------------------------------
# Provisioning
# ---------------------------------------------------------------------------

def ensure_contact_attributes(integration, access_token: str) -> dict:
    """Make sure every event field exists on Dynamics contacts. Idempotent."""
    result: dict = {"field_map": {}, "created": [], "reused": [], "errors": []}
    attributes, err = list_contact_attributes(integration, access_token)
    if err:
        result["errors"].append(f"Could not list Dynamics contact columns: {err}")
        return result

    prefix = publisher_prefix(integration, access_token)
    changed = False
    for spec in crm_fields.FIELD_SPECS:
        attribute = _find_existing(attributes, spec, prefix)
        if attribute is None:
            create_err = _create_attribute(integration, access_token, spec, prefix)
            if create_err:
                result["errors"].append(f"{spec['label']}: {create_err}")
                continue
            changed = True
            result["created"].append(spec["label"])
            continue
        result["reused"].append(spec["label"])
        if attribute.get("type") in _OPTION_TYPES:
            known = {label.lower() for label in (attribute.get("options") or {})}
            for title in spec["options"]:
                if title.lower() in known:
                    continue
                option_err = _insert_option(integration, access_token, attribute["name"], title)
                if option_err:
                    result["errors"].append(f"{spec['label']} option {title}: {option_err}")
                else:
                    changed = True

    if changed:
        publish_err = _publish(integration, access_token)
        if publish_err:
            result["errors"].append(f"Publishing contact columns: {publish_err}")
        # New columns and options get their logical names and values from
        # Dynamics, so read them back.
        attributes, err = list_contact_attributes(integration, access_token)
        if err:
            result["errors"].append(f"Could not re-read Dynamics contact columns: {err}")
            return result

    for spec in crm_fields.FIELD_SPECS:
        attribute = _find_existing(attributes, spec, prefix)
        if attribute is None:
            continue
        if attribute.get("type") not in _SUPPORTED_TYPES:
            result["errors"].append(
                f"{spec['label']}: matched column {attribute.get('name')} is type "
                f"{attribute.get('type')}, which cannot hold this value - it will be skipped"
            )
            continue
        result["field_map"][spec["key"]] = _entry_for(attribute)
    return result


def provision(integration, access_token: str) -> dict:
    return crm_fields.run_provisioning(
        integration,
        CONFIG_KEY,
        lambda: ensure_contact_attributes(integration, access_token),
        "Dynamics 365",
    )


def resolve_field_map(integration, access_token: str) -> dict:
    return crm_fields.resolve_field_map(
        integration,
        CONFIG_KEY,
        crm_fields.FIELD_KEYS,
        lambda: ensure_contact_attributes(integration, access_token),
        "Dynamics 365",
    )


# ---------------------------------------------------------------------------
# Value mapping: lead -> Dynamics
# ---------------------------------------------------------------------------

def _format(entry: dict, value):
    field_type = entry.get("type")
    if field_type in _OPTION_TYPES:
        titles = value if isinstance(value, list) else [value]
        options = {label.lower(): option for label, option in (entry.get("options") or {}).items()}
        picked = [options[title.lower()] for title in titles if title.lower() in options]
        if not picked:
            return None
        return picked[0] if field_type == PICKLIST else ",".join(str(option) for option in picked)
    if field_type in _TEXT_TYPES:
        if isinstance(value, list):
            value = ", ".join(value)
        default = _MEMO_LENGTH if field_type == MEMO else _STRING_LENGTH
        return str(value)[: int(entry.get("max_length") or default)]
    if field_type == DATETIME:
        return value if isinstance(value, str) else None
    return None


def custom_fields_for_lead(lead, field_map: dict) -> dict:
    """The contact entries for our fields, keyed by Dynamics logical name."""
    values = crm_fields.lead_field_values(lead)
    payload: dict = {}
    for key, entry in field_map.items():
        name = (entry or {}).get("name")
        if not name or key not in values:
            continue
        formatted = _format(entry, values[key])
        if formatted not in (None, ""):
            payload[name] = formatted
    return payload


# ---------------------------------------------------------------------------
# Value mapping: Dynamics -> lead
# ---------------------------------------------------------------------------

def field_names(field_map: dict) -> list[str]:
    """Logical names of our columns, to add to a contact $select."""
    names: list[str] = []
    for key in crm_fields.FIELD_KEYS:
        name = (field_map.get(key) or {}).get("name")
        if name and name not in names:
            names.append(name)
    return names


def extract_custom_values(record: dict, field_map: dict) -> dict:
    """
    The event fields a Dynamics contact carries, for
    crm_fields.apply_inbound_values. A choice comes back as its number and
    choices as "100000001,100000007".
    """

    def read(key: str):
        name = (field_map.get(key) or {}).get("name")
        return (record or {}).get(name) if name else None

    return crm_fields.extract_inbound(
        field_map, read, is_option=lambda entry: entry.get("type") in _OPTION_TYPES
    )
