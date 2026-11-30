"""
HubSpot custom contact property provisioning.

When a workspace connects HubSpot we make sure the contact properties this
product writes to exist in the customer's HubSpot portal, so nobody has to
create them by hand. New ones are created in a "Pana Outbound" property group:

    Lead Source                (single-line text) always "Pana Outbound", so a
                                                  lead from this product is
                                                  identifiable
    Event Name                 (single-line text) event the lead is mapped to
    Event Lead Interest Level  (dropdown)         Cold / Warm / Hot
    Event Lead Tags            (checkboxes)       Exhibitor / Sponsor / Investor /
                                                  Partner / High Priority /
                                                  Decision Maker / Urgent / VIP
    Event Notes                (multi-line text)  the lead's most recent note
    Next Follow-up Date        (date and time)    when the lead is due a follow-up
    LinkedIn Profile           (single-line text) the lead's LinkedIn URL
    Pana Lead URL              (single-line text) link back to the lead in Pana

First name, last name, email, phone, job title and company are HubSpot's own
contact properties and are never provisioned.

Provisioning checks before it creates. Every contact property in the portal is
listed first and matched by internal name, then by label; a match is reused,
never duplicated, and a dropdown/checkbox match only gets the options it is
missing. When the property list cannot be read nothing is created at all, since
a blind create could duplicate a property the portal already has under another
internal name.

The resolved property per logical key (internal name, type, option label ->
value) is stored on Connection.config, so pushes keep writing to the property
we matched and send the option values that portal actually uses.

The value mapping is shared with Attio (attio_attributes), so a lead reads the
same in either CRM.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone as dt_timezone

import requests
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.integrations.services import attio_attributes
from apps.integrations.services.attio_attributes import (
    EVENT_CONVERSATION_NOTES,
    EVENT_LEAD_INTEREST_LEVEL,
    EVENT_LEAD_TAGS,
    EVENT_NAME,
    INTEREST_LEVEL_OPTIONS,
    LEAD_SOURCE,
    LEAD_SOURCE_VALUE,
    LEAD_TAG_OPTIONS,
    NEXT_FOLLOW_UP_DATE,
    PANA_LEAD_URL,
    pana_lead_url_for,
)

logger = logging.getLogger(__name__)

utc = dt_timezone.utc

HUBSPOT_API_BASE = "https://api.hubapi.com"
CONTACT_PROPERTIES_URL = f"{HUBSPOT_API_BASE}/crm/v3/properties/contacts"
CONTACT_PROPERTY_GROUPS_URL = f"{CONTACT_PROPERTIES_URL}/groups"

PROPERTY_GROUP_NAME = "pana_events"
PROPERTY_GROUP_LABEL = "Pana Outbound"
# HubSpot's own default group, used when the Pana group cannot be created.
FALLBACK_GROUP_NAME = "contactinformation"

LINKEDIN_PROFILE = "linkedin_profile"

# HubSpot caps a string property value at 65,536 characters.
_MAX_TEXT_LENGTH = 65_000
# Multiple checkbox values travel as one string, separated by semicolons.
_MULTI_VALUE_SEPARATOR = ";"

# Ordered so the properties land in the customer's portal in a sensible order.
# "key" is our stable identifier; "name" is only the internal name we request
# when creating - a pre-existing property may live under another. "options" is
# the set of values we write: created on a dropdown/checkbox property, and
# topped up on an existing one of that type (an existing "Lead Source" dropdown
# gains a "Pana Outbound" option).
PROPERTY_SPECS: list[dict] = [
    {
        "key": LEAD_SOURCE,
        "name": "lead_source",
        "label": "Lead Source",
        "description": "System the lead originated from.",
        "type": "string",
        "field_type": "text",
        "options": [LEAD_SOURCE_VALUE],
        "aliases": [],
    },
    {
        "key": EVENT_NAME,
        "name": "event_name",
        "label": "Event Name",
        "description": "Event the lead was captured at.",
        "type": "string",
        "field_type": "text",
        "options": [],
        "aliases": [],
    },
    {
        "key": EVENT_LEAD_INTEREST_LEVEL,
        "name": "event_lead_interest_level",
        "label": "Event Lead Interest Level",
        "description": "Interest level captured at the event.",
        "type": "enumeration",
        "field_type": "select",
        "options": INTEREST_LEVEL_OPTIONS,
        "aliases": [],
    },
    {
        "key": EVENT_LEAD_TAGS,
        "name": "event_lead_tags",
        "label": "Event Lead Tags",
        "description": "Tags applied to the lead at the event.",
        "type": "enumeration",
        "field_type": "checkbox",
        "options": LEAD_TAG_OPTIONS,
        "aliases": [],
    },
    {
        "key": EVENT_CONVERSATION_NOTES,
        "name": "event_notes",
        "name_aliases": ["event_conversation_notes"],
        "label": "Event Notes",
        "description": "Notes from the conversation with the lead.",
        "type": "string",
        "field_type": "textarea",
        "options": [],
        "aliases": ["Event Conversation Notes"],
    },
    {
        "key": NEXT_FOLLOW_UP_DATE,
        "name": "next_follow_up_date",
        "label": "Next Follow-up Date",
        "description": "When the lead is due a follow-up.",
        "type": "datetime",
        "field_type": "date",
        "options": [],
        "aliases": ["Next Follow Up Date"],
    },
    {
        "key": LINKEDIN_PROFILE,
        # The name earlier versions of this integration read from.
        "name": "linkedin_url",
        "label": "LinkedIn Profile",
        "description": "The lead's LinkedIn profile URL.",
        "type": "string",
        "field_type": "text",
        "options": [],
        "aliases": ["LinkedIn URL", "LinkedIn Profile URL"],
    },
    {
        "key": PANA_LEAD_URL,
        "name": "pana_lead_url",
        "label": "Pana Lead URL",
        "description": "Link to the lead in Pana Outbound.",
        "type": "string",
        "field_type": "text",
        "options": [],
        "aliases": [],
    },
]

CUSTOM_PROPERTY_KEYS = [spec["key"] for spec in PROPERTY_SPECS]
DEFAULT_PROPERTY_NAMES = frozenset(
    name
    for spec in PROPERTY_SPECS
    for name in [spec["name"], *spec.get("name_aliases", [])]
)

# Written by this product only; never read back onto a lead. The event a lead
# belongs to is decided by the sync target, not by HubSpot, and the lead URL is
# derived from the lead itself.
OUTBOUND_ONLY_KEYS = frozenset({LEAD_SOURCE, EVENT_NAME, PANA_LEAD_URL})

# HubSpot-owned properties whose option labels are cached at connect time, so
# a sync or webhook can store "Marketing Qualified Lead" rather than
# "marketingqualifiedlead".
LABELLED_HUBSPOT_PROPERTIES = ("lifecyclestage", "hs_lead_status")

CONFIG_PROPERTY_MAP_KEY = "hubspot_contact_properties"
CONFIG_OPTION_LABELS_KEY = "hubspot_option_labels"
CONFIG_PROVISIONED_AT_KEY = "hubspot_properties_provisioned_at"

# A push heals an unprovisioned connection at most this often. A portal that
# never granted the schema scopes would otherwise pay a property list and a
# round of failed creates on every lead save.
REPROVISION_INTERVAL = timedelta(seconds=0)

_SUPPORTED_TYPES = {"string", "enumeration", "date", "datetime"}

_TIMEOUT = 20

_SPEC_BY_KEY = {spec["key"]: spec for spec in PROPERTY_SPECS}


def _headers(access_token: str) -> dict:
    return {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }


# ---------------------------------------------------------------------------
# HubSpot API helpers
# ---------------------------------------------------------------------------

def list_contact_properties(access_token: str) -> tuple[list[dict], str | None]:
    """Every live (non-archived) contact property in the portal, or an error."""
    try:
        resp = requests.get(
            CONTACT_PROPERTIES_URL,
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
    except Exception as exc:
        return [], str(exc)
    if resp.status_code != 200:
        return [], f"HTTP {resp.status_code}: {resp.text[:300]}"
    try:
        return resp.json().get("results") or [], None
    except ValueError:
        return [], "HubSpot returned an unreadable property list"


def _list_property_groups(access_token: str) -> tuple[list[dict], str | None]:
    try:
        resp = requests.get(
            CONTACT_PROPERTY_GROUPS_URL,
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
    except Exception as exc:
        return [], str(exc)
    if resp.status_code != 200:
        return [], f"HTTP {resp.status_code}: {resp.text[:300]}"
    return resp.json().get("results") or [], None


def ensure_property_group(access_token: str) -> str:
    """
    The group new properties are created in: the "Pana Outbound" group, created
    when missing. Falls back to HubSpot's "Contact information" group when the
    group cannot be read or created - a property in the wrong group is still
    far better than no property.
    """
    groups, err = _list_property_groups(access_token)
    if err:
        logger.warning("Could not list HubSpot contact property groups: %s", err)
        return FALLBACK_GROUP_NAME

    for group in groups:
        if group.get("archived"):
            continue
        name = (group.get("name") or "").strip().lower()
        label = (group.get("label") or "").strip().lower()
        if name == PROPERTY_GROUP_NAME or label == PROPERTY_GROUP_LABEL.lower():
            return group.get("name") or PROPERTY_GROUP_NAME

    payload = {"name": PROPERTY_GROUP_NAME, "label": PROPERTY_GROUP_LABEL, "displayOrder": -1}
    try:
        resp = requests.post(
            CONTACT_PROPERTY_GROUPS_URL,
            json=payload,
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
        if resp.status_code in (200, 201):
            return PROPERTY_GROUP_NAME
        # 409: created concurrently by another connect - it exists now.
        if resp.status_code == 409:
            return PROPERTY_GROUP_NAME
        logger.warning(
            "Could not create HubSpot property group %s: HTTP %s %s",
            PROPERTY_GROUP_NAME,
            resp.status_code,
            resp.text[:300],
        )
    except Exception as exc:
        logger.warning("Could not create HubSpot property group %s: %s", PROPERTY_GROUP_NAME, exc)
    return FALLBACK_GROUP_NAME


def _is_writable(prop: dict) -> bool:
    """False for calculated / read-only properties a push could never write."""
    if prop.get("calculated"):
        return False
    metadata = prop.get("modificationMetadata") or {}
    return not metadata.get("readOnlyValue")


def _find_existing(properties: list[dict], spec: dict) -> dict | None:
    """
    Match an already-present property by internal name (or name alias), then by label (or one
    of the spec's aliases). Archived and read-only properties are ignored.
    """
    live = [prop for prop in properties if not prop.get("archived") and _is_writable(prop)]

    wanted_names = [spec["name"], *spec.get("name_aliases", [])]
    for wanted in wanted_names:
        wanted_name = wanted.strip().lower()
        for prop in live:
            if (prop.get("name") or "").strip().lower() == wanted_name:
                return prop

    wanted_labels = [spec["label"], *spec.get("aliases", [])]
    for wanted in wanted_labels:
        wanted_label = wanted.strip().lower()
        for prop in live:
            if (prop.get("label") or "").strip().lower() == wanted_label:
                return prop
    return None


def _option_payload(titles: list[str]) -> list[dict]:
    return [
        {"label": title, "value": title, "displayOrder": index, "hidden": False}
        for index, title in enumerate(titles)
    ]


def _create_property(access_token: str, spec: dict, group_name: str) -> tuple[dict | None, str | None]:
    payload = {
        "name": spec["name"],
        "label": spec["label"],
        "description": spec["description"],
        "groupName": group_name,
        "type": spec["type"],
        "fieldType": spec["field_type"],
        "formField": False,
    }
    if spec["type"] == "enumeration":
        payload["options"] = _option_payload(spec["options"])
    try:
        resp = requests.post(
            CONTACT_PROPERTIES_URL,
            json=payload,
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
    except Exception as exc:
        return None, str(exc)
    if resp.status_code in (200, 201):
        return resp.json() or {}, None
    return None, f"HTTP {resp.status_code}: {resp.text[:300]}"


def _update_property_label(access_token: str, name: str, new_label: str) -> tuple[dict | None, str | None]:
    """Update a property's label in HubSpot (e.g. migrating alias to new terminology)."""
    try:
        resp = requests.patch(
            f"{CONTACT_PROPERTIES_URL}/{name}",
            headers=_headers(access_token),
            json={"label": new_label},
            timeout=_TIMEOUT,
        )
    except Exception as exc:
        return None, str(exc)
    if resp.status_code in (200, 201):
        return resp.json() or {}, None
    return None, f"HTTP {resp.status_code}: {resp.text[:300]}"


def _read_property(access_token: str, name: str) -> dict | None:
    try:
        resp = requests.get(
            f"{CONTACT_PROPERTIES_URL}/{name}",
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
        if resp.status_code == 200:
            return resp.json() or None
    except Exception as exc:
        logger.warning("Could not read HubSpot property %s: %s", name, exc)
    return None


def _ensure_options(access_token: str, prop: dict, wanted: list[str]) -> tuple[dict, list[str]]:
    """
    Add any of `wanted` a dropdown/checkbox property is missing, matched by
    label or value. HubSpot's PATCH replaces the whole option list, so the
    existing options are sent back untouched ahead of the new ones.

    Returns (property as it now stands, error strings).
    """
    if prop.get("type") != "enumeration" or not wanted:
        return prop, []

    existing = prop.get("options") or []
    known = set()
    for option in existing:
        known.add((option.get("label") or "").strip().lower())
        known.add((option.get("value") or "").strip().lower())
    missing = [title for title in wanted if title.strip().lower() not in known]
    if not missing:
        return prop, []

    options = [
        {
            "label": option.get("label") or option.get("value") or "",
            "value": option.get("value") or "",
            "displayOrder": option.get("displayOrder", index),
            "hidden": bool(option.get("hidden")),
        }
        for index, option in enumerate(existing)
    ]
    start = len(options)
    options.extend(
        {"label": title, "value": title, "displayOrder": start + offset, "hidden": False}
        for offset, title in enumerate(missing)
    )

    name = prop.get("name") or ""
    try:
        resp = requests.patch(
            f"{CONTACT_PROPERTIES_URL}/{name}",
            json={"options": options},
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
    except Exception as exc:
        return prop, [f"options {', '.join(missing)}: {exc}"]
    if resp.status_code in (200, 201):
        return resp.json() or {**prop, "options": options}, []
    return prop, [f"options {', '.join(missing)}: HTTP {resp.status_code}: {resp.text[:300]}"]


def _entry_for(prop: dict) -> dict:
    """What a push needs to know about a resolved property."""
    options = {}
    if prop.get("type") == "enumeration":
        for option in prop.get("options") or []:
            label = (option.get("label") or "").strip()
            value = (option.get("value") or "").strip()
            if label and value:
                options[label] = value
    return {
        "name": prop.get("name") or "",
        "type": prop.get("type") or "string",
        "options": options,
    }


def _option_labels(properties: list[dict]) -> dict:
    """{property name: {option value: option label}} for the HubSpot-owned ones."""
    labels: dict = {}
    for prop in properties:
        name = prop.get("name")
        if name not in LABELLED_HUBSPOT_PROPERTIES:
            continue
        labels[name] = {
            (option.get("value") or ""): (option.get("label") or option.get("value") or "")
            for option in prop.get("options") or []
            if option.get("value")
        }
    return labels


# ---------------------------------------------------------------------------
# Provisioning
# ---------------------------------------------------------------------------

def ensure_contact_properties(access_token: str) -> dict:
    """
    Make sure every custom property (and its options) exists on HubSpot
    contacts. Idempotent - reconnecting never duplicates anything.

    Returns {"property_map": {key: entry}, "option_labels": {...},
    "created": [...], "reused": [...], "errors": [...]}.
    """
    result: dict = {
        "property_map": {},
        "option_labels": {},
        "created": [],
        "reused": [],
        "errors": [],
    }
    if not access_token:
        result["errors"].append("No HubSpot access token available")
        return result

    properties, err = list_contact_properties(access_token)
    if err:
        # Without the list we cannot tell what already exists, and creating
        # blind risks a duplicate of a property the portal has under another
        # internal name. Nothing is created until the list can be read.
        result["errors"].append(f"Could not list HubSpot contact properties: {err}")
        return result

    result["option_labels"] = _option_labels(properties)
    group_name: str | None = None

    for spec in PROPERTY_SPECS:
        existing = _find_existing(properties, spec)

        if existing is None:
            if group_name is None:
                group_name = ensure_property_group(access_token)
            created, create_err = _create_property(access_token, spec, group_name)
            if create_err and "409" in create_err[:8]:
                # Another connect created it between our list and our create.
                created = _read_property(access_token, spec["name"])
                if created and (created.get("archived") or not _is_writable(created)):
                    created = None
                    create_err = (
                        f"a property named {spec['name']} exists in HubSpot but is archived "
                        "or read-only - restore it under Settings > Properties"
                    )
            if created is None:
                result["errors"].append(f"{spec['label']}: {create_err or 'create failed'}")
                continue
            properties.append(created)
            existing = created
            result["created"].append(spec["label"])
        else:
            existing_type = existing.get("type")
            if existing_type != spec["type"]:
                logger.info(
                    "Reusing HubSpot property %s for %s: it is type %s, we provision %s",
                    existing.get("name"),
                    spec["label"],
                    existing_type,
                    spec["type"],
                )
            existing_label = (existing.get("label") or "").strip()
            if existing_label and existing_label.lower() != spec["label"].strip().lower() and existing.get("name"):
                updated, update_err = _update_property_label(access_token, existing["name"], spec["label"])
                if updated:
                    existing["label"] = spec["label"]
                    logger.info("Updated HubSpot property %s label from %r to %r", existing["name"], existing_label, spec["label"])
                elif update_err:
                    logger.warning("Could not update HubSpot property %s label: %s", existing["name"], update_err)
            result["reused"].append(spec["label"])

        existing, option_errors = _ensure_options(access_token, existing, spec["options"])
        result["errors"].extend(f"{spec['label']} {e}" for e in option_errors)

        if existing.get("type") not in _SUPPORTED_TYPES:
            result["errors"].append(
                f"{spec['label']}: matched property {existing.get('name')} is type "
                f"{existing.get('type')}, which cannot hold this value - it will be skipped"
            )
            continue
        result["property_map"][spec["key"]] = _entry_for(existing)

    return result


def _config_of(connection) -> dict:
    config = getattr(connection, "config", None)
    return config if isinstance(config, dict) else {}


def _default_entry(spec: dict) -> dict:
    return {
        "name": spec["name"],
        "type": spec["type"],
        "options": {title: title for title in spec["options"]} if spec["type"] == "enumeration" else {},
    }


def default_property_map() -> dict:
    """The properties as we would create them, for a connection not yet provisioned."""
    return {spec["key"]: _default_entry(spec) for spec in PROPERTY_SPECS}


def has_stored_property_map(connection) -> bool:
    """True once provisioning has resolved every property for this connection."""
    stored = _config_of(connection).get(CONFIG_PROPERTY_MAP_KEY) or {}
    return all((stored.get(key) or {}).get("name") for key in CUSTOM_PROPERTY_KEYS)


def get_property_map(connection) -> dict:
    """Resolved logical key -> property entry, defaulting to our own properties."""
    stored = _config_of(connection).get(CONFIG_PROPERTY_MAP_KEY) or {}
    resolved = {}
    for spec in PROPERTY_SPECS:
        entry = stored.get(spec["key"])
        resolved[spec["key"]] = entry if isinstance(entry, dict) and entry.get("name") else _default_entry(spec)
    return resolved


def get_option_labels(connection) -> dict:
    return _config_of(connection).get(CONFIG_OPTION_LABELS_KEY) or {}


def store_property_map(connection, property_map: dict, option_labels: dict | None = None) -> None:
    """
    Persist the resolved map (keeping only the properties we currently use)
    and stamp the attempt, even when nothing resolved, so on-demand healing
    is throttled.
    """
    config = dict(connection.config or {})
    merged = {
        key: value
        for key, value in (config.get(CONFIG_PROPERTY_MAP_KEY) or {}).items()
        if key in CUSTOM_PROPERTY_KEYS
    }
    merged.update({k: v for k, v in property_map.items() if k in CUSTOM_PROPERTY_KEYS})
    config[CONFIG_PROPERTY_MAP_KEY] = merged
    if option_labels:
        config[CONFIG_OPTION_LABELS_KEY] = option_labels
    config[CONFIG_PROVISIONED_AT_KEY] = timezone.now().isoformat()
    connection.config = config
    connection.save(update_fields=["config", "updated_at"])


def provision_for_connection(connection, access_token: str) -> dict:
    """Ensure the properties exist, then persist the resolved property map."""
    result = ensure_contact_properties(access_token)
    try:
        store_property_map(connection, result["property_map"], result["option_labels"])
    except Exception:
        logger.exception(
            "Failed to persist HubSpot property map for connection %s",
            getattr(connection, "pk", None),
        )
    return result


def _provisioned_recently(connection) -> bool:
    stamp = parse_datetime(str(_config_of(connection).get(CONFIG_PROVISIONED_AT_KEY) or ""))
    return stamp is not None and timezone.now() - stamp < REPROVISION_INTERVAL


def provision_response(result: dict) -> dict:
    """API payload for a provisioning run, with a hint when every property failed."""
    payload = {
        "created": result["created"],
        "reused": result["reused"],
        "errors": result["errors"],
        "properties": {key: entry["name"] for key, entry in result["property_map"].items()},
    }
    # Nothing created and nothing reused means HubSpot refused to show or
    # create properties at all, which is the scope problem below.
    if result["errors"] and not result["created"] and not result["reused"]:
        payload["hint"] = (
            "HubSpot did not let Pana read or create contact properties. This usually "
            "means the connection was authorized without the crm.schemas.contacts.read "
            "and crm.schemas.contacts.write scopes - disconnect and reconnect HubSpot, "
            "and make sure the HubSpot app lists those scopes."
        )
    return payload


def resolve_property_map(integration, access_token: str | None) -> dict:
    """
    The property map to push with.

    Connections made before provisioning existed, or whose last provisioning
    left a property unresolved, are healed here by provisioning on demand - at
    most once per REPROVISION_INTERVAL. Anything that is not a real Connection
    (tests, legacy adapters) gets our default property names.
    """
    from apps.integrations.models import Connection

    connection = getattr(integration, "connection", integration)
    if not isinstance(connection, Connection):
        return default_property_map()
    if has_stored_property_map(connection) or not access_token or _provisioned_recently(connection):
        return get_property_map(connection)

    try:
        result = provision_for_connection(connection, access_token)
    except Exception:
        logger.exception("HubSpot property provisioning failed for connection %s", connection.pk)
        return get_property_map(connection)
    if result["errors"]:
        logger.warning(
            "HubSpot property provisioning for connection %s finished with errors: %s",
            connection.pk,
            result["errors"],
        )
    return get_property_map(connection)


# ---------------------------------------------------------------------------
# Value mapping: lead -> HubSpot
# ---------------------------------------------------------------------------

def event_name_for(lead) -> str:
    """
    The lead's event name. HubSpot has always sent the name stored on the lead
    first (unlike Attio, which prefers the mapped event's current name), so an
    existing portal keeps seeing the same value.
    """
    name = (getattr(lead, "event_name", None) or "").strip()
    if name:
        return name
    event = getattr(lead, "event", None)
    return (getattr(event, "name", None) or "").strip()


def _follow_up_date_only(lead) -> str:
    """The follow-up's calendar day, for a portal whose property is date-only."""
    value = getattr(lead, "next_follow_up_date", None)
    if not value:
        return ""
    if timezone.is_aware(value):
        value = value.astimezone(utc)
    return value.date().isoformat()


def _format_value(entry: dict, value) -> str | None:
    """
    Shape one value for the property type the portal actually has. Returns
    None when the value cannot be written - an option the property does not
    have is left out rather than failing the whole contact.
    """
    prop_type = entry.get("type") or "string"
    if prop_type == "enumeration":
        options = entry.get("options") or {}
        titles = value if isinstance(value, list) else [value]
        values = [options[title] for title in titles if title in options]
        if not values:
            return None
        return _MULTI_VALUE_SEPARATOR.join(values)
    if prop_type == "string":
        if isinstance(value, list):
            value = _MULTI_VALUE_SEPARATOR.join(value)
        return str(value)[:_MAX_TEXT_LENGTH]
    return None


def custom_properties_for_lead(lead, property_map: dict) -> dict:
    """
    The HubSpot contact properties for our custom fields, with the lead's
    current values. Empty values are left out, so a push never clears what
    someone typed into HubSpot.
    """
    props: dict = {}

    def put(key: str, value) -> None:
        entry = property_map.get(key)
        if not entry or not entry.get("name") or not value:
            return
        formatted = _format_value(entry, value)
        if formatted:
            props[entry["name"]] = formatted

    put(LEAD_SOURCE, LEAD_SOURCE_VALUE)
    put(EVENT_NAME, event_name_for(lead))
    put(EVENT_LEAD_INTEREST_LEVEL, attio_attributes.interest_level_for(lead))
    put(EVENT_LEAD_TAGS, attio_attributes.lead_tags_for(lead))
    put(EVENT_CONVERSATION_NOTES, attio_attributes.conversation_notes_for(lead))
    put(LINKEDIN_PROFILE, (getattr(lead, "linkedin_url", None) or "").strip())
    put(PANA_LEAD_URL, pana_lead_url_for(lead))

    follow_up = property_map.get(NEXT_FOLLOW_UP_DATE)
    if follow_up and follow_up.get("name"):
        follow_up_type = follow_up.get("type")
        if follow_up_type == "datetime":
            value = attio_attributes.next_follow_up_for(lead)
        elif follow_up_type == "date":
            value = _follow_up_date_only(lead)
        elif follow_up_type == "string":
            value = attio_attributes.next_follow_up_for(lead)
        else:
            value = ""
        if value:
            props[follow_up["name"]] = value

    return props


# ---------------------------------------------------------------------------
# Value mapping: HubSpot -> lead
# ---------------------------------------------------------------------------

def contact_property_names(property_map: dict) -> list[str]:
    """Internal names of our custom properties, to request on a contact read."""
    return [entry["name"] for entry in property_map.values() if entry.get("name")]


def _as_timestamp_text(raw: str) -> str:
    """
    HubSpot sends a datetime as ISO 8601 on reads, but as epoch milliseconds in
    webhooks; a date as 'YYYY-MM-DD' on reads and midnight-UTC milliseconds in
    webhooks. Everything is normalised to ISO text for the shared parser.
    """
    raw = (raw or "").strip()
    if raw.isdigit():
        try:
            return datetime.fromtimestamp(int(raw) / 1000, tz=utc).isoformat()
        except (OverflowError, OSError, ValueError):
            return ""
    return raw


def _read_titles(entry: dict, raw: str) -> list[str]:
    """Option values (or plain text) -> the titles we provision."""
    parts = [part.strip() for part in (raw or "").split(_MULTI_VALUE_SEPARATOR) if part.strip()]
    if entry.get("type") != "enumeration":
        return parts
    labels = {value: label for label, value in (entry.get("options") or {}).items()}
    return [labels.get(part, part) for part in parts]


def extract_custom_values(properties: dict, property_map: dict) -> dict:
    """
    Pull our custom properties out of a HubSpot contact's `properties` block,
    keyed the way attio_attributes.apply_custom_values_to_lead reads them.
    Keys the contact did not carry come back empty, which applies as "no
    change".
    """
    properties = properties or {}

    def raw(key: str) -> str | None:
        entry = property_map.get(key) or {}
        name = entry.get("name")
        if not name or name not in properties:
            return None
        value = properties.get(name)
        return "" if value is None else str(value)

    custom: dict = {}

    interest_entry = property_map.get(EVENT_LEAD_INTEREST_LEVEL) or {}
    interest = raw(EVENT_LEAD_INTEREST_LEVEL)
    titles = _read_titles(interest_entry, interest or "")
    custom[EVENT_LEAD_INTEREST_LEVEL] = titles[0] if titles else ""

    tags_entry = property_map.get(EVENT_LEAD_TAGS) or {}
    custom[EVENT_LEAD_TAGS] = _read_titles(tags_entry, raw(EVENT_LEAD_TAGS) or "")

    custom[EVENT_CONVERSATION_NOTES] = (raw(EVENT_CONVERSATION_NOTES) or "").strip()
    custom[NEXT_FOLLOW_UP_DATE] = _as_timestamp_text(raw(NEXT_FOLLOW_UP_DATE) or "")
    custom[LINKEDIN_PROFILE] = (raw(LINKEDIN_PROFILE) or "").strip()
    return custom


def apply_custom_values_to_lead(lead, custom: dict) -> list[str]:
    """
    Write inbound HubSpot values onto a lead. Returns the changed field names.

    Interest level, tags (and the decision maker flag they carry), notes and
    the follow-up date use the same rules as Attio. Lead Source, Event Name and
    Pana Lead URL are outbound only.
    """
    changed = attio_attributes.apply_custom_values_to_lead(lead, custom)

    linkedin = (custom.get(LINKEDIN_PROFILE) or "").strip()[:500]
    if linkedin and linkedin != (lead.linkedin_url or ""):
        lead.linkedin_url = linkedin
        changed.append("linkedin_url")
    return changed
