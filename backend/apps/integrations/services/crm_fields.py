"""
The event fields a lead carries into Pipedrive, Salesforce, Zoho CRM and
Microsoft Dynamics 365.

HubSpot (hubspot_properties) and Attio (attio_attributes) provision the same
set, and every value here comes from the helpers they already use, so a lead
reads the same in every CRM:

    Lead Source                text          always "Pana Outbound"
    Event Name                 text          event the lead is mapped to
    Event Lead Interest Level  single select Cold / Warm / Hot
    Event Lead Tags            multi select  Exhibitor / Sponsor / Investor /
                                             Partner / High Priority /
                                             Decision Maker / Urgent / VIP
    Event Notes                long text     the lead's most recent note
    Next Follow-up Date        date and time when the lead is due a follow-up
    LinkedIn Profile           url           the lead's LinkedIn URL
    Pana Lead URL              url           link back to the lead in Pana

Each CRM service turns FIELD_SPECS into its own field types, reuses a field
that already exists under the same label instead of creating a duplicate, and
stores the field it resolved per logical key on Connection.config. Pushes only
ever write to fields in that map, so a CRM where provisioning failed (usually a
missing admin permission) still gets the standard contact fields.
"""

from __future__ import annotations

import logging
from datetime import timedelta, timezone as dt_timezone
from typing import Callable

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
)

logger = logging.getLogger(__name__)

utc = dt_timezone.utc

# Same logical key as hubspot_properties.LINKEDIN_PROFILE.
LINKEDIN_PROFILE = "linkedin_profile"
# Standard fields some CRMs only hand back alongside the event fields (a
# Pipedrive job title in a custom field, a Salesforce Contact's account).
INBOUND_JOB_TITLE = "job_title"
INBOUND_COMPANY = "company"
_INBOUND_TEXT_LIMIT = 150  # Lead.job_title / Lead.company

TEXT = "text"
LONG_TEXT = "long_text"
SELECT = "select"
MULTISELECT = "multiselect"
DATETIME = "datetime"
URL = "url"

FIELD_SPECS: list[dict] = [
    {
        "key": LEAD_SOURCE,
        "label": "Lead Source",
        "description": "System the lead originated from.",
        "kind": TEXT,
        "options": [LEAD_SOURCE_VALUE],
        "aliases": [],
    },
    {
        "key": EVENT_NAME,
        "label": "Event Name",
        "description": "Event the lead was captured at.",
        "kind": TEXT,
        "options": [],
        "aliases": [],
    },
    {
        "key": EVENT_LEAD_INTEREST_LEVEL,
        "label": "Event Lead Interest Level",
        "description": "Interest level captured at the event.",
        "kind": SELECT,
        "options": INTEREST_LEVEL_OPTIONS,
        "aliases": [],
    },
    {
        "key": EVENT_LEAD_TAGS,
        "label": "Event Lead Tags",
        "description": "Tags applied to the lead at the event.",
        "kind": MULTISELECT,
        "options": LEAD_TAG_OPTIONS,
        "aliases": [],
    },
    {
        "key": EVENT_CONVERSATION_NOTES,
        "label": "Event Notes",
        "description": "Notes from the conversation with the lead.",
        "kind": LONG_TEXT,
        "options": [],
        "aliases": ["Event Conversation Notes"],
    },
    {
        "key": NEXT_FOLLOW_UP_DATE,
        "label": "Next Follow-up Date",
        "description": "When the lead is due a follow-up.",
        "kind": DATETIME,
        "options": [],
        "aliases": ["Next Follow Up Date"],
    },
    {
        "key": LINKEDIN_PROFILE,
        "label": "LinkedIn Profile",
        "description": "The lead's LinkedIn profile URL.",
        "kind": URL,
        "options": [],
        "aliases": ["LinkedIn", "LinkedIn URL", "LinkedIn Profile URL"],
    },
    {
        "key": PANA_LEAD_URL,
        "label": "Pana Lead URL",
        "description": "Link to the lead in Pana Outbound.",
        "kind": URL,
        "options": [],
        "aliases": [],
    },
]

FIELD_KEYS = [spec["key"] for spec in FIELD_SPECS]
SPEC_BY_KEY = {spec["key"]: spec for spec in FIELD_SPECS}

# A push heals an incomplete field map at most this often, so a CRM user who
# lacks the permission to create fields does not pay for a failed round of
# creates on every lead save.
REPROVISION_INTERVAL = timedelta(hours=1)


def labels_for(spec: dict) -> list[str]:
    """The spec's label and aliases, lower-cased, for matching existing fields."""
    return [label.strip().lower() for label in [spec["label"], *spec.get("aliases", [])]]


# ---------------------------------------------------------------------------
# Lead values
# ---------------------------------------------------------------------------

def lead_field_values(lead) -> dict:
    """
    The lead's value per logical key, empty ones left out so a push never
    clears what someone typed into the CRM.

    Select values are option titles, multi selects a list of titles, and the
    follow-up an ISO 8601 instant in UTC ending in "Z".
    """
    values = {
        LEAD_SOURCE: LEAD_SOURCE_VALUE,
        EVENT_NAME: attio_attributes.event_name_for(lead),
        EVENT_LEAD_INTEREST_LEVEL: attio_attributes.interest_level_for(lead) or "",
        EVENT_LEAD_TAGS: attio_attributes.lead_tags_for(lead),
        EVENT_CONVERSATION_NOTES: attio_attributes.conversation_notes_for(lead),
        NEXT_FOLLOW_UP_DATE: attio_attributes.next_follow_up_for(lead),
        LINKEDIN_PROFILE: (getattr(lead, "linkedin_url", None) or "").strip(),
        PANA_LEAD_URL: attio_attributes.pana_lead_url_for(lead),
    }
    return {key: value for key, value in values.items() if value}


def follow_up_date_only(lead) -> str:
    """The follow-up's calendar day, for a CRM field that holds a date only."""
    value = getattr(lead, "next_follow_up_date", None)
    if not value:
        return ""
    if timezone.is_aware(value):
        value = value.astimezone(utc)
    return value.date().isoformat()


def follow_up_with_offset(lead) -> str:
    """The follow-up as '2026-07-01T09:30:00+00:00', for CRMs that reject 'Z'."""
    instant = attio_attributes.next_follow_up_for(lead)
    return instant[:-1] + "+00:00" if instant.endswith("Z") else instant


# ---------------------------------------------------------------------------
# Field map storage
# ---------------------------------------------------------------------------

def _connection_of(integration):
    from apps.integrations.models import Connection

    connection = getattr(integration, "connection", integration)
    return connection if isinstance(connection, Connection) else None


def stored_field_map(integration, config_key: str) -> dict:
    connection = _connection_of(integration)
    if connection is None:
        return {}
    stored = (connection.config or {}).get(config_key)
    return stored if isinstance(stored, dict) else {}


def store_field_map(integration, config_key: str, field_map: dict) -> dict:
    """
    Merge newly resolved fields over the stored map and stamp the attempt, even
    when nothing resolved, so healing on push is throttled. Returns the map.
    """
    connection = _connection_of(integration)
    if connection is None:
        return dict(field_map)
    config = dict(connection.config or {})
    merged = dict(config.get(config_key) or {})
    merged.update(field_map)
    config[config_key] = merged
    config[f"{config_key}_provisioned_at"] = timezone.now().isoformat()
    connection.config = config
    connection.save(update_fields=["config", "updated_at"])
    return merged


def _provisioned_recently(integration, config_key: str) -> bool:
    connection = _connection_of(integration)
    if connection is None:
        return False
    stamp = parse_datetime(str((connection.config or {}).get(f"{config_key}_provisioned_at") or ""))
    return stamp is not None and timezone.now() - stamp < REPROVISION_INTERVAL


def run_provisioning(integration, config_key: str, provision: Callable[[], dict], provider: str) -> dict:
    """
    Run one provisioning pass and persist what it resolved. `provision` returns
    {"field_map", "created", "reused", "errors"}; the result is returned with
    "field_map" replaced by the merged, stored map.
    """
    try:
        result = provision()
    except Exception:
        logger.exception("%s field provisioning failed", provider)
        result = {"field_map": {}, "created": [], "reused": [], "errors": ["provisioning failed"]}
    if result.get("errors"):
        logger.warning("%s field provisioning finished with errors: %s", provider, result["errors"])
    result["field_map"] = store_field_map(integration, config_key, result.get("field_map") or {})
    return result


def resolve_field_map(
    integration,
    config_key: str,
    required_keys,
    provision: Callable[[], dict],
    provider: str,
) -> dict:
    """
    The field map to push with. A connection missing one of `required_keys` is
    healed by provisioning here, at most once per REPROVISION_INTERVAL. Anything
    that is not a real Connection (tests, legacy adapters) pushes standard
    fields only.
    """
    if _connection_of(integration) is None:
        return {}
    stored = stored_field_map(integration, config_key)
    if all(stored.get(key) for key in required_keys):
        return stored
    if _provisioned_recently(integration, config_key):
        return stored
    return run_provisioning(integration, config_key, provision, provider)["field_map"]


def provision_response(result: dict) -> dict:
    """What connect (and the provision endpoints) report about provisioning."""
    payload = {
        "created": result.get("created", []),
        "reused": result.get("reused", []),
        "errors": result.get("errors", []),
    }
    if "field_map" in result:
        payload["fields"] = {
            key: (entry or {}).get("name") or (entry or {}).get("key") or ""
            for key, entry in (result.get("field_map") or {}).items()
        }
    return payload


# ---------------------------------------------------------------------------
# Inbound: CRM -> lead
# ---------------------------------------------------------------------------

def inbound_values(
    *,
    interest: str = "",
    tags: list[str] | None = None,
    notes: str = "",
    follow_up: str = "",
    linkedin: str = "",
    job_title: str = "",
    company: str = "",
) -> dict:
    """
    The shape attio_attributes.apply_custom_values_to_lead reads, plus the
    job title and company when a CRM hands them back here. An empty value
    means "the CRM said nothing", which never clears the lead.
    """
    return {
        EVENT_LEAD_INTEREST_LEVEL: interest or "",
        EVENT_LEAD_TAGS: list(tags or []),
        EVENT_CONVERSATION_NOTES: (notes or "").strip(),
        NEXT_FOLLOW_UP_DATE: (follow_up or "").strip(),
        LINKEDIN_PROFILE: (linkedin or "").strip(),
        INBOUND_JOB_TITLE: (job_title or "").strip(),
        INBOUND_COMPANY: (company or "").strip(),
    }


def option_titles(value, options: dict, *, separator: str = ",") -> list[str]:
    """
    Titles for a select value read from a CRM. `options` is the stored
    {title: CRM value}; a value the map does not know is kept as-is, since
    some CRMs return the title itself.
    """
    if value in (None, ""):
        return []
    if isinstance(value, (list, tuple)):
        parts = list(value)
    else:
        parts = str(value).split(separator)
    by_value = {str(option_value).strip(): title for title, option_value in (options or {}).items()}
    titles = []
    for part in parts:
        if isinstance(part, dict):
            part = part.get("label") or part.get("value") or part.get("id") or ""
        text = str(part).strip()
        if text:
            titles.append(by_value.get(text, text))
    return titles


def extract_inbound(
    field_map: dict,
    read: Callable[[str], object],
    *,
    is_option: Callable[[dict], bool],
    separator: str = ",",
) -> dict:
    """
    inbound_values(...) from one CRM record. `read(logical_key)` returns the
    record's raw value for that field, or None when the record does not carry
    it; `is_option(entry)` says whether the resolved field is a select whose
    values need mapping back to titles.
    """

    def text(key: str) -> str:
        value = read(key)
        if value in (None, ""):
            return ""
        if isinstance(value, (list, tuple)):
            return ", ".join(str(part) for part in value)
        return str(value)

    def titles(key: str) -> list[str]:
        entry = field_map.get(key) or {}
        if is_option(entry):
            return option_titles(read(key), entry.get("options") or {}, separator=separator)
        # A text field that already existed holds "Sponsor, VIP".
        return [part.strip() for part in text(key).split(",") if part.strip()]

    interest = titles(EVENT_LEAD_INTEREST_LEVEL)
    return inbound_values(
        interest=interest[0] if interest else "",
        tags=titles(EVENT_LEAD_TAGS),
        notes=text(EVENT_CONVERSATION_NOTES),
        follow_up=text(NEXT_FOLLOW_UP_DATE),
        linkedin=text(LINKEDIN_PROFILE),
    )


def apply_inbound_values(lead, custom: dict) -> list[str]:
    """
    Write event-field values read from a CRM onto a lead, with the rules
    HubSpot and Attio use (interest level, tags and the decision-maker flag,
    the notes thread, the follow-up), plus the LinkedIn URL, job title and
    company. Lead Source, Event Name and Pana Lead URL are outbound only, as
    in HubSpot and Attio. Returns changed fields.
    """
    changed = attio_attributes.apply_custom_values_to_lead(lead, custom)
    linkedin = (custom.get(LINKEDIN_PROFILE) or "").strip()[:500]
    if linkedin and linkedin != (lead.linkedin_url or ""):
        lead.linkedin_url = linkedin
        changed.append("linkedin_url")
    for key, attr in ((INBOUND_JOB_TITLE, "job_title"), (INBOUND_COMPANY, "company")):
        value = (custom.get(key) or "").strip()[:_INBOUND_TEXT_LIMIT]
        if value and value != (getattr(lead, attr) or ""):
            setattr(lead, attr, value)
            changed.append(attr)
    return changed


def save_inbound_values(lead, custom: dict) -> list[str]:
    """apply_inbound_values, then save only what changed."""
    changed = apply_inbound_values(lead, custom)
    if changed:
        lead.save(update_fields=[*dict.fromkeys(changed), "updated_at"])
    return changed


def leads_for_crm_record(workspace_id, provider: str, crm_id: str):
    """
    Leads in the workspace linked to this CRM record: the lead the CRM owns
    (matched_crm_id) or a lead pushed to it (raw_payload.crm_links), so a lead
    captured in Pana and pushed out still receives the CRM's edits.
    """
    from django.db.models import Q

    from apps.leads.models import Lead

    crm_id = (crm_id or "").strip()
    if not crm_id:
        return Lead.objects.none()
    linked = Q(**{f"raw_payload__crm_links__{provider}__id": crm_id})
    return Lead.objects.filter(workspace_id=workspace_id).filter(Q(matched_crm_id=crm_id) | linked)


def build_sync_hook(extract: Callable[[dict], dict], provider: str):
    """
    A crm_sync upsert hook: after each page, read the event fields back onto
    the synced leads. `extract(raw_record)` returns inbound_values(...).
    One lead failing never stops the rest.
    """

    def hook(pairs: list) -> list[str]:
        errors: list[str] = []
        for lead, contact in pairs:
            try:
                save_inbound_values(lead, extract(contact.raw or {}))
            except Exception as exc:
                logger.exception("Could not apply %s event fields to lead %s", provider, lead.id)
                errors.append(f"lead {lead.id}: {str(exc)[:200]}")
        return errors

    return hook
