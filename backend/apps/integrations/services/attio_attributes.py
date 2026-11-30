"""
Attio custom attribute provisioning for the People object.

When a workspace connects Attio we make sure the attributes this product
writes to exist in the customer's Attio workspace, so nobody has to create
them by hand:

    Lead Source                (text)        always "Pana Outbound", so a lead
                                             from this product is identifiable
    Event Name                 (text)        name of the event the lead is mapped to
    Event Lead Interest Level  (select)      Cold / Warm / Hot
    Event Lead Tags            (multiselect) Exhibitor / Sponsor / Investor /
                                             Partner / High Priority /
                                             Decision Maker / Urgent / VIP
    Event Notes                (text)        the lead's most recent note
    Next Follow-up Date        (date)        when the lead is due a follow-up
    Pana Lead URL              (text)        link back to the lead in Pana

These seven are the only attributes we provision. LinkedIn Profile needs none:
it goes to the `linkedin` attribute Attio ships on every People object.

The attributes an earlier version of this integration created (Lead Status,
Lead Tag, Lead Notes, Event Source) are archived on connect so a workspace
that connected before this change ends up with the new set only.

Provisioning is idempotent: existing attributes are matched by api_slug and
then by title, and reused instead of being recreated. The resolved
logical-key -> api_slug map is stored on Connection.config so pushes keep
writing to the attribute we matched, even when the customer's workspace
already had one under a different slug.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone as dt_timezone

utc = dt_timezone.utc

import requests
from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)

ATTIO_API_BASE = "https://api.attio.com/v2"
PEOPLE_OBJECT = "people"

LEAD_SOURCE_VALUE = "Pana Outbound"

LEAD_SOURCE = "lead_source"
EVENT_NAME = "event_name"
EVENT_LEAD_INTEREST_LEVEL = "event_lead_interest_level"
EVENT_LEAD_TAGS = "event_lead_tags"
EVENT_CONVERSATION_NOTES = "event_conversation_notes"
NEXT_FOLLOW_UP_DATE = "next_follow_up_date"
# Attio has no way to change an attribute's type, so carrying the time meant
# retiring the original date attribute and provisioning a timestamp one beside
# it. The logical key is unchanged; only the slug in Attio moved.
NEXT_FOLLOW_UP_SLUG = "next_follow_up_at"
LEGACY_FOLLOW_UP_DATE_SLUG = "next_follow_up_date"
PANA_LEAD_URL = "pana_lead_url"

INTEREST_LEVEL_OPTIONS = ["Cold", "Warm", "Hot"]
LEAD_TAG_OPTIONS = [
    "Exhibitor",
    "Sponsor",
    "Investor",
    "Partner",
    "High Priority",
    "Decision Maker",
    "Urgent",
    "VIP",
]

TAG_DECISION_MAKER = "Decision Maker"

# Ordered so the attributes land in the customer's Attio workspace in a
# sensible order. "key" is our stable identifier; "api_slug" is only the slug
# we request when creating - a pre-existing attribute may live under another.
ATTRIBUTE_SPECS: list[dict] = [
    {
        "key": LEAD_SOURCE,
        "api_slug": LEAD_SOURCE,
        "title": "Lead Source",
        "description": "System the lead originated from.",
        "type": "text",
        "options": [],
        "is_multiselect": False,
    },
    {
        "key": EVENT_NAME,
        "api_slug": EVENT_NAME,
        "title": "Event Name",
        "description": "Event the lead was captured at.",
        "type": "text",
        "options": [],
        "is_multiselect": False,
    },
    {
        "key": EVENT_LEAD_INTEREST_LEVEL,
        "api_slug": EVENT_LEAD_INTEREST_LEVEL,
        "title": "Event Lead Interest Level",
        "description": "Interest level captured at the event.",
        "type": "select",
        "options": INTEREST_LEVEL_OPTIONS,
        "is_multiselect": False,
    },
    {
        "key": EVENT_LEAD_TAGS,
        "api_slug": EVENT_LEAD_TAGS,
        "title": "Event Lead Tags",
        "description": "Tags applied to the lead at the event.",
        "type": "select",
        "options": LEAD_TAG_OPTIONS,
        "is_multiselect": True,
    },
    {
        "key": EVENT_CONVERSATION_NOTES,
        "api_slug": "event_notes",
        "slug_aliases": [EVENT_CONVERSATION_NOTES],
        "title": "Event Notes",
        "aliases": ["Event Conversation Notes"],
        "description": "Notes from the conversation with the lead.",
        "type": "text",
        "options": [],
        "is_multiselect": False,
    },
    {
        "key": NEXT_FOLLOW_UP_DATE,
        "api_slug": NEXT_FOLLOW_UP_SLUG,
        "title": "Next Follow-up Date",
        "description": "When the lead is due a follow-up.",
        "type": "timestamp",
        "options": [],
        "is_multiselect": False,
    },
    {
        "key": PANA_LEAD_URL,
        "api_slug": PANA_LEAD_URL,
        "title": "Pana Lead URL",
        "description": "Link to the lead in Pana Outbound.",
        "type": "text",
        "options": [],
        "is_multiselect": False,
    },
]

CUSTOM_ATTRIBUTE_KEYS = [spec["key"] for spec in ATTRIBUTE_SPECS]
SELECT_ATTRIBUTE_KEYS = {spec["key"] for spec in ATTRIBUTE_SPECS if spec["type"] == "select"}

# Attributes provisioned by earlier versions of this integration. They are
# archived on connect - Attio has no attribute delete, archiving is how an
# attribute is taken out of the workspace. "Event Name" is deliberately absent:
# it is still one of ours.
LEGACY_ATTRIBUTE_SLUGS = [
    "lead_status",
    "lead_tag",
    "lead_notes",
    "event_source",
    LEGACY_FOLLOW_UP_DATE_SLUG,
]
LEGACY_ATTRIBUTE_TITLES = ["Lead Status", "Lead Tag", "Lead Notes", "Event Source"]

CONFIG_SLUG_MAP_KEY = "attio_attribute_slugs"

_TIMEOUT = 20


def _headers(access_token: str) -> dict:
    return {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }


# ---------------------------------------------------------------------------
# Attio API helpers
# ---------------------------------------------------------------------------

def list_people_attributes(access_token: str) -> list[dict]:
    """Return every attribute defined on the Attio people object."""
    url = f"{ATTIO_API_BASE}/objects/{PEOPLE_OBJECT}/attributes"
    attributes: list[dict] = []
    limit = 500
    offset = 0
    try:
        while True:
            resp = requests.get(
                url,
                headers=_headers(access_token),
                params={"limit": limit, "offset": offset},
                timeout=_TIMEOUT,
            )
            if resp.status_code != 200:
                logger.warning(
                    "Attio attributes query returned status %s: %s",
                    resp.status_code,
                    resp.text[:300],
                )
                break
            page = resp.json().get("data") or []
            attributes.extend(page)
            if len(page) < limit:
                break
            offset += limit
    except Exception as exc:
        logger.warning("Failed to fetch Attio people attributes: %s", exc)
    return attributes


def _attribute_ref(attribute: dict) -> str | None:
    """Identifier usable in attribute-scoped URLs (prefer the immutable id)."""
    attr_id = (attribute.get("id") or {}).get("attribute_id")
    return attr_id or attribute.get("api_slug")


def _find_existing(attributes: list[dict], spec: dict) -> dict | None:
    """
    Match an already-present attribute by api_slug (or slug alias), then by title.

    Archived attributes are ignored - the retired date-typed "Next Follow-up
    Date" must never be matched by title and reused as the timestamp one.
    """
    live = [attr for attr in attributes if not attr.get("is_archived")]

    wanted_slugs = [spec["api_slug"], *spec.get("slug_aliases", [])]
    for wanted in wanted_slugs:
        wanted_slug = wanted.strip().lower()
        for attr in live:
            if (attr.get("api_slug") or "").strip().lower() == wanted_slug:
                return attr

    wanted_titles = [spec["title"], *spec.get("aliases", [])]
    for wanted in wanted_titles:
        wanted_title = wanted.strip().lower()
        for attr in live:
            if (attr.get("title") or "").strip().lower() == wanted_title:
                return attr
    return None


def _create_attribute(access_token: str, spec: dict) -> tuple[dict | None, str | None]:
    url = f"{ATTIO_API_BASE}/objects/{PEOPLE_OBJECT}/attributes"
    payload = {
        "data": {
            "title": spec["title"],
            "description": spec["description"],
            "api_slug": spec["api_slug"],
            "type": spec["type"],
            "is_required": False,
            "is_unique": False,
            "is_multiselect": bool(spec.get("is_multiselect")),
            "config": {},
        }
    }
    try:
        resp = requests.post(url, json=payload, headers=_headers(access_token), timeout=_TIMEOUT)
        if resp.status_code in (200, 201):
            return resp.json().get("data") or {}, None
        return None, f"HTTP {resp.status_code}: {resp.text[:300]}"
    except Exception as exc:
        return None, str(exc)


def _update_attribute_title(access_token: str, attribute_ref: str, new_title: str) -> str | None:
    """Update an attribute's title in Attio (e.g. migrating alias to new terminology)."""
    url = f"{ATTIO_API_BASE}/objects/{PEOPLE_OBJECT}/attributes/{attribute_ref}"
    payload = {"data": {"title": new_title}}
    try:
        resp = requests.patch(url, json=payload, headers=_headers(access_token), timeout=_TIMEOUT)
        if resp.status_code in (200, 201, 204):
            return None
        return f"HTTP {resp.status_code}: {resp.text[:300]}"
    except Exception as exc:
        return str(exc)


def _archive_attribute(access_token: str, attribute_ref: str) -> str | None:
    """Archive one people attribute. Returns an error string, or None."""
    url = f"{ATTIO_API_BASE}/objects/{PEOPLE_OBJECT}/attributes/{attribute_ref}"
    payload = {"data": {"is_archived": True}}
    try:
        resp = requests.patch(url, json=payload, headers=_headers(access_token), timeout=_TIMEOUT)
        if resp.status_code in (200, 201, 204):
            return None
        return f"HTTP {resp.status_code}: {resp.text[:300]}"
    except Exception as exc:
        return str(exc)


def _list_select_options(access_token: str, attribute_ref: str) -> list[dict]:
    url = f"{ATTIO_API_BASE}/objects/{PEOPLE_OBJECT}/attributes/{attribute_ref}/options"
    try:
        resp = requests.get(url, headers=_headers(access_token), timeout=_TIMEOUT)
        if resp.status_code == 200:
            return resp.json().get("data") or []
        logger.warning(
            "Attio select options query for %s returned status %s: %s",
            attribute_ref,
            resp.status_code,
            resp.text[:300],
        )
    except Exception as exc:
        logger.warning("Failed to fetch Attio select options for %s: %s", attribute_ref, exc)
    return []


def _create_select_option(access_token: str, attribute_ref: str, title: str) -> str | None:
    url = f"{ATTIO_API_BASE}/objects/{PEOPLE_OBJECT}/attributes/{attribute_ref}/options"
    payload = {"data": {"title": title}}
    try:
        resp = requests.post(url, json=payload, headers=_headers(access_token), timeout=_TIMEOUT)
        if resp.status_code in (200, 201):
            return None
        return f"HTTP {resp.status_code}: {resp.text[:300]}"
    except Exception as exc:
        return str(exc)


def _ensure_select_options(access_token: str, attribute: dict, wanted: list[str]) -> list[str]:
    """Create any predefined option that is missing. Returns error strings."""
    attribute_ref = _attribute_ref(attribute)
    if not attribute_ref:
        return ["attribute has no id or api_slug"]

    attr_type = attribute.get("type")
    if attr_type is not None and attr_type != "select":
        logger.info(
            "Attio attribute %s is type %s, not select - skipping option provisioning",
            attribute.get("api_slug"),
            attr_type,
        )
        return []

    existing = {
        (opt.get("title") or "").strip().lower()
        for opt in _list_select_options(access_token, attribute_ref)
    }
    errors = []
    for title in wanted:
        if title.strip().lower() in existing:
            continue
        err = _create_select_option(access_token, attribute_ref, title)
        if err:
            errors.append(f"{title}: {err}")
    return errors


# ---------------------------------------------------------------------------
# Provisioning
# ---------------------------------------------------------------------------

def _is_legacy(attribute: dict) -> bool:
    """True for an attribute this integration used to create and no longer uses."""
    slug = (attribute.get("api_slug") or "").strip().lower()
    title = (attribute.get("title") or "").strip().lower()

    # A slug we retired by name goes first: the timestamp attribute that
    # replaced "Next Follow-up Date" carries the same title, so the title guard
    # below would otherwise protect the very attribute we are replacing.
    if slug in {s.lower() for s in LEGACY_ATTRIBUTE_SLUGS}:
        return True

    # Never archive something we are about to match as one of ours.
    for spec in ATTRIBUTE_SPECS:
        if slug == spec["api_slug"].strip().lower() or title == spec["title"].strip().lower():
            return False

    return title in {t.lower() for t in LEGACY_ATTRIBUTE_TITLES}


def archive_legacy_attributes(access_token: str, attributes: list[dict]) -> dict:
    """
    Archive the attributes earlier versions of this integration created.

    Attio has no attribute delete, so archiving is how an attribute leaves the
    workspace. Already-archived attributes are skipped. Returns
    {"archived": [titles], "errors": [...]}.
    """
    outcome: dict = {"archived": [], "errors": []}
    for attribute in attributes:
        if attribute.get("is_archived"):
            continue
        if not _is_legacy(attribute):
            continue
        attribute_ref = _attribute_ref(attribute)
        if not attribute_ref:
            continue
        title = attribute.get("title") or attribute.get("api_slug") or attribute_ref
        err = _archive_attribute(access_token, attribute_ref)
        if err:
            outcome["errors"].append(f"{title}: {err}")
        else:
            outcome["archived"].append(title)
    return outcome


def ensure_people_attributes(access_token: str) -> dict:
    """
    Archive the attributes we no longer use, then make sure every current
    custom attribute (and its select options) exists on the Attio people
    object. Idempotent - reconnecting never duplicates anything.

    Returns {"slug_map": {key: api_slug}, "created": [...], "reused": [...],
    "archived": [...], "errors": [...]}.
    """
    result: dict = {"slug_map": {}, "created": [], "reused": [], "archived": [], "errors": []}
    if not access_token:
        result["errors"].append("No Attio access token available")
        return result

    attributes = list_people_attributes(access_token)

    removal = archive_legacy_attributes(access_token, attributes)
    result["archived"] = removal["archived"]
    result["errors"].extend(removal["errors"])
    if removal["archived"]:
        archived = {t.strip().lower() for t in removal["archived"]}
        attributes = [
            attr
            for attr in attributes
            if (attr.get("title") or attr.get("api_slug") or "").strip().lower() not in archived
        ]

    for spec in ATTRIBUTE_SPECS:
        existing = _find_existing(attributes, spec)

        if existing is None:
            created, err = _create_attribute(access_token, spec)
            if err or created is None:
                result["errors"].append(f"{spec['title']}: {err or 'create failed'}")
                continue
            attributes.append(created)
            existing = created
            result["created"].append(spec["title"])
        else:
            existing_type = existing.get("type")
            if existing_type is not None and existing_type != spec["type"]:
                logger.warning(
                    "Reusing Attio attribute %s for %s: it is type %s, we provision %s",
                    existing.get("api_slug"),
                    spec["title"],
                    existing_type,
                    spec["type"],
                )
            existing_title = (existing.get("title") or "").strip()
            if existing_title and existing_title.lower() != spec["title"].strip().lower():
                _update_attribute_title(access_token, _attr_ref(existing), spec["title"])
                existing["title"] = spec["title"]
                logger.info("Updated Attio attribute %s title from %r to %r", existing.get("api_slug"), existing_title, spec["title"])
            result["reused"].append(spec["title"])

        result["slug_map"][spec["key"]] = existing.get("api_slug") or spec["api_slug"]

        if spec["options"]:
            option_errors = _ensure_select_options(access_token, existing, spec["options"])
            result["errors"].extend(f"{spec['title']} option {e}" for e in option_errors)

    return result


def has_stored_slug_map(connection) -> bool:
    """True once provisioning has resolved every attribute for this connection."""
    stored = (getattr(connection, "config", None) or {}).get(CONFIG_SLUG_MAP_KEY) or {}
    return all(stored.get(key) for key in CUSTOM_ATTRIBUTE_KEYS)


def get_slug_map(connection) -> dict:
    """Resolved logical key -> api_slug map, defaulting to our own slugs."""
    stored = (getattr(connection, "config", None) or {}).get(CONFIG_SLUG_MAP_KEY) or {}
    return {spec["key"]: stored.get(spec["key"]) or spec["api_slug"] for spec in ATTRIBUTE_SPECS}


def store_slug_map(connection, slug_map: dict) -> None:
    """
    Persist the resolved map, keeping only the attributes we currently use so
    a connection made before this change stops carrying the retired slugs.
    """
    if not slug_map:
        return
    config = dict(connection.config or {})
    merged = {
        key: value
        for key, value in (config.get(CONFIG_SLUG_MAP_KEY) or {}).items()
        if key in CUSTOM_ATTRIBUTE_KEYS
    }
    merged.update({k: v for k, v in slug_map.items() if k in CUSTOM_ATTRIBUTE_KEYS})
    config[CONFIG_SLUG_MAP_KEY] = merged
    connection.config = config
    connection.save(update_fields=["config", "updated_at"])


def provision_for_connection(connection, access_token: str) -> dict:
    """Ensure attributes exist, then persist the resolved slug map."""
    result = ensure_people_attributes(access_token)
    if result["slug_map"]:
        try:
            store_slug_map(connection, result["slug_map"])
        except Exception:
            logger.exception(
                "Failed to persist Attio attribute slug map for connection %s",
                getattr(connection, "pk", None),
            )
    return result


# ---------------------------------------------------------------------------
# Value mapping: lead -> Attio
# ---------------------------------------------------------------------------

_INTEREST_TO_TITLE = {"cold": "Cold", "warm": "Warm", "hot": "Hot"}
_TITLE_TO_INTEREST = {v.lower(): k for k, v in _INTEREST_TO_TITLE.items()}

_TAG_BY_LOWER = {title.lower(): title for title in LEAD_TAG_OPTIONS}


def select_value(title: str) -> list[dict]:
    return [{"option": title}]


def multi_select_value(titles: list[str]) -> list[dict]:
    return [{"option": title} for title in titles]


def text_value(text: str) -> list[dict]:
    return [{"value": text}]


def timestamp_value(value: str) -> list[dict]:
    return [{"value": value}]


def _tag_title(tag) -> str:
    """A tag entry is either a plain title or a {'title': ...} object."""
    if isinstance(tag, dict):
        return str(tag.get("title") or tag.get("name") or "").strip()
    return str(tag or "").strip()


def _tag_titles(raw) -> list[str]:
    if not isinstance(raw, list):
        return []
    return [title for title in (_tag_title(tag) for tag in raw) if title]


def _is_decision_maker(lead) -> bool:
    if getattr(lead, "decision_maker", False):
        return True
    return (getattr(lead, "decision_role", None) or "").strip().lower() == "decision_maker"


def interest_level_for(lead) -> str | None:
    """'Cold' / 'Warm' / 'Hot' from the lead's event interest level."""
    return _INTEREST_TO_TITLE.get((getattr(lead, "event_interest_level", None) or "").strip().lower())


def lead_tags_for(lead) -> list[str]:
    """
    The lead's tags, narrowed to the options we provision in Attio and
    returned in the order those options are defined. A lead flagged as a
    decision maker always carries the "Decision Maker" tag.
    """
    selected = {
        _TAG_BY_LOWER[title.lower()]
        for title in _tag_titles(getattr(lead, "tags", None))
        if title.lower() in _TAG_BY_LOWER
    }
    if _is_decision_maker(lead):
        selected.add(TAG_DECISION_MAKER)
    return [title for title in LEAD_TAG_OPTIONS if title in selected]


def conversation_notes_for(lead) -> str:
    """
    The lead's most recent note. Each push overwrites the Attio field, so it
    always shows the newest note - a 5th note added after the 4th was pushed
    replaces it on the next push. Notes with no text (mention-only) are skipped.

    A lead with no notes of its own falls back to the free-text notes field.
    """
    try:
        bodies = lead.lead_notes.order_by("-created_at").values_list("body", flat=True)
        latest = next((body.strip() for body in bodies if (body or "").strip()), "")
    except Exception:
        latest = ""
    if latest:
        return latest
    return (getattr(lead, "notes", None) or "").strip()


def _numbered_notes_for(lead) -> str:
    """The lead's notes in the numbered format earlier versions pushed."""
    try:
        bodies = lead.lead_notes.order_by("created_at").values_list("body", flat=True)
    except Exception:
        return ""
    lines = [body.strip() for body in bodies if (body or "").strip()]
    return "\n".join(f"Note{number}: {line}" for number, line in enumerate(lines, 1))


def _follow_up_timezone(lead):
    """
    The real zone the follow-up's wall clock belongs to.

    next_follow_up_date holds the time the user typed pinned to UTC, and the
    product renders it back in UTC - so "9:00 AM" in Pana is 09:00 with no zone
    attached to it. Attio renders a timestamp in each viewer's own zone, so that
    wall clock has to be anchored to a real zone before it is sent, or 9:00 AM
    reads as 2:30 PM to someone in IST.

    The event's own timezone decides it. "UTC" there is the model default and
    indistinguishable from never having been set, so it defers to
    PANA_DEFAULT_TIMEZONE, and only a workspace that set neither stays on UTC.
    """
    name = (getattr(getattr(lead, "event", None), "timezone", None) or "").strip()
    if not name or name.upper() == "UTC":
        name = str(getattr(settings, "PANA_DEFAULT_TIMEZONE", "") or "").strip()
    if not name:
        return utc
    try:
        return ZoneInfo(name)
    except Exception:
        logger.warning("Unknown timezone %r on the follow-up date - sending it as UTC", name)
        return utc


def next_follow_up_for(lead) -> str:
    """
    The lead's next follow-up as an ISO 8601 instant in UTC, or '' when there is
    none. The stored clock face is re-anchored to the lead's real zone first,
    so Attio renders back the same time the product shows.
    """
    value = getattr(lead, "next_follow_up_date", None)
    if not value:
        return ""
    if timezone.is_aware(value):
        value = value.astimezone(utc)
    wall_clock = value.replace(tzinfo=None)
    return wall_clock.replace(tzinfo=_follow_up_timezone(lead)).astimezone(utc).isoformat().replace(
        "+00:00", "Z"
    )


def _frontend_base_url() -> str:
    return (
        getattr(settings, "FRONTEND_URL", "")
        or getattr(settings, "APP_DOMAIN", "")
        or ""
    ).rstrip("/")


def pana_lead_url_for(lead) -> str:
    """Link to the lead's page in Pana, or '' when no app URL is configured."""
    base = _frontend_base_url()
    workspace_id = getattr(lead, "workspace_id", None)
    lead_ref = getattr(lead, "slug", None) or getattr(lead, "id", None)
    if not base or not workspace_id or not lead_ref:
        return ""
    return f"{base}/events/{workspace_id}/leads/{lead_ref}"


def event_name_for(lead) -> str:
    """Name of the event this lead is mapped to."""
    event = getattr(lead, "event", None)
    name = (getattr(event, "name", None) or "").strip()
    if not name:
        name = (getattr(lead, "event_name", None) or "").strip()
    return name


def custom_values_for_lead(lead, slug_map: dict, available_slugs=None) -> dict:
    """
    Build the Attio `values` entries for our custom attributes with the
    lead's current, real values. Attributes missing from `available_slugs`
    are skipped so a push never fails on an unprovisioned workspace.
    """
    values: dict = {}

    def usable(key: str) -> str | None:
        slug = slug_map.get(key)
        if not slug:
            return None
        if available_slugs is not None and slug not in available_slugs:
            return None
        return slug

    slug = usable(LEAD_SOURCE)
    if slug:
        values[slug] = text_value(LEAD_SOURCE_VALUE)

    slug = usable(EVENT_NAME)
    if slug:
        event_name = event_name_for(lead)
        if event_name:
            values[slug] = text_value(event_name)

    slug = usable(EVENT_LEAD_INTEREST_LEVEL)
    if slug:
        interest = interest_level_for(lead)
        if interest:
            values[slug] = select_value(interest)

    slug = usable(EVENT_LEAD_TAGS)
    if slug:
        tags = lead_tags_for(lead)
        if tags:
            values[slug] = multi_select_value(tags)

    slug = usable(EVENT_CONVERSATION_NOTES)
    if slug:
        notes = conversation_notes_for(lead)
        if notes:
            values[slug] = text_value(notes)

    slug = usable(NEXT_FOLLOW_UP_DATE)
    if slug:
        follow_up = next_follow_up_for(lead)
        if follow_up:
            values[slug] = timestamp_value(follow_up)

    slug = usable(PANA_LEAD_URL)
    if slug:
        lead_url = pana_lead_url_for(lead)
        if lead_url:
            values[slug] = text_value(lead_url)

    return values


# ---------------------------------------------------------------------------
# Value mapping: Attio -> lead
# ---------------------------------------------------------------------------

def _first_entry(values: dict, slug: str | None):
    if not slug:
        return None
    entries = values.get(slug) or []
    return entries[0] if entries else None


def _entry_title(entry: dict) -> str:
    option = entry.get("option")
    if isinstance(option, dict):
        return (option.get("title") or "").strip()
    if isinstance(option, str):
        return option.strip()
    return (entry.get("title") or entry.get("value") or "").strip()


def read_select_title(values: dict, slug: str | None) -> str:
    entry = _first_entry(values, slug)
    if not entry:
        return ""
    return _entry_title(entry)


def read_select_titles(values: dict, slug: str | None) -> list[str]:
    """Every selected option title of a multiselect attribute."""
    if not slug:
        return []
    titles = []
    for entry in values.get(slug) or []:
        title = _entry_title(entry)
        if title:
            titles.append(title)
    return titles


def read_text(values: dict, slug: str | None) -> str:
    entry = _first_entry(values, slug)
    if not entry:
        return ""
    return (entry.get("value") or "").strip()


def extract_custom_values(values: dict, slug_map: dict) -> dict:
    """Pull our custom attributes out of an Attio record's `values` block."""
    return {
        LEAD_SOURCE: read_text(values, slug_map.get(LEAD_SOURCE)),
        EVENT_NAME: read_text(values, slug_map.get(EVENT_NAME)),
        EVENT_LEAD_INTEREST_LEVEL: read_select_title(
            values, slug_map.get(EVENT_LEAD_INTEREST_LEVEL)
        ),
        EVENT_LEAD_TAGS: read_select_titles(values, slug_map.get(EVENT_LEAD_TAGS)),
        EVENT_CONVERSATION_NOTES: read_text(values, slug_map.get(EVENT_CONVERSATION_NOTES)),
        NEXT_FOLLOW_UP_DATE: read_text(values, slug_map.get(NEXT_FOLLOW_UP_DATE)),
    }


def _parse_follow_up(text: str, tz):
    """
    Attio sends a timestamp as a full ISO 8601 instant. A bare 'YYYY-MM-DD' is
    still accepted, so a workspace whose attribute predates the timestamp change
    keeps syncing while it is being migrated.

    The instant is turned back into the wall clock the product stores: read in
    `tz`, then pinned to UTC - the exact inverse of `next_follow_up_for`.
    """
    text = (text or "").strip()
    if not text:
        return None

    parsed = parse_datetime(text)
    if parsed is None:
        day = parse_date(text[:10])
        if day is None:
            return None
        # A date carries no time of day, so there is no clock face to move.
        return datetime(day.year, day.month, day.day, tzinfo=utc)

    if timezone.is_naive(parsed):
        # No offset: already the wall clock the product stores.
        return parsed.replace(tzinfo=utc)
    return parsed.astimezone(tz).replace(tzinfo=utc)


def _is_date_only(text: str) -> bool:
    """'2026-09-24' carries a day but no time; a full ISO string carries both."""
    return len((text or "").strip()) == 10


def _local_date(value):
    return timezone.localtime(value).date() if timezone.is_aware(value) else value.date()


def _tag_definitions(workspace_id) -> dict[str, dict]:
    """
    Lower-cased title -> the tag entry the product stores on a lead
    ({tag_id, title, color}), from the workspace's tags and the system
    defaults. A workspace tag wins over a default of the same title.
    """
    from django.db.models import Q
    from apps.tags.models import Tag

    definitions: dict[str, dict] = {}
    tags = Tag.objects.filter(
        Q(workspace_id=workspace_id) | Q(is_system_default=True, workspace__isnull=True)
    ).order_by("is_system_default", "-created_at")
    for tag in tags:
        definitions.setdefault(
            tag.title.strip().lower(),
            {"tag_id": str(tag.tag_id), "title": tag.title, "color": tag.color},
        )
    return definitions


def _merged_tags(existing_raw, incoming: list[str], definitions: dict[str, dict] | None = None) -> list:
    """
    Apply Attio's tag selection to the lead's tags. Tags outside the set we
    provision are left untouched - Attio knows nothing about them.

    Tags are stored the way the product stores them - {tag_id, title, color}
    from the workspace's tag definitions - so a tag that arrived from Attio
    shows its colour. A kept tag that is still a bare title is upgraded; a
    title with no definition stays a bare title.
    """
    definitions = definitions or {}

    def as_entry(tag):
        if isinstance(tag, dict):
            return tag
        return dict(definitions.get(_tag_title(tag).lower()) or {}) or tag

    merged: list = []
    kept: set[str] = set()
    for tag in existing_raw if isinstance(existing_raw, list) else []:
        title = _tag_title(tag)
        canonical = _TAG_BY_LOWER.get(title.lower())
        if canonical is None:
            merged.append(tag)
        elif canonical in incoming and canonical not in kept:
            merged.append(as_entry(tag))
            kept.add(canonical)
    for title in LEAD_TAG_OPTIONS:
        if title in incoming and title not in kept:
            merged.append(as_entry(title))
            kept.add(title)
    return merged


def apply_custom_values_to_lead(lead, custom: dict) -> list[str]:
    """
    Write inbound Attio values onto a lead. Returns the changed field names.

    Lead Source / Event Name / Pana Lead URL are outbound markers only - the
    event a lead belongs to is decided by the sync target, not by Attio, and
    the lead URL is derived from the lead itself.
    """
    changed: list[str] = []

    interest = _TITLE_TO_INTEREST.get(
        (custom.get(EVENT_LEAD_INTEREST_LEVEL) or "").strip().lower()
    )
    if interest and lead.event_interest_level != interest:
        lead.event_interest_level = interest
        changed.append("event_interest_level")

    incoming_tags = [
        _TAG_BY_LOWER[title.strip().lower()]
        for title in (custom.get(EVENT_LEAD_TAGS) or [])
        if title.strip().lower() in _TAG_BY_LOWER
    ]
    # An empty selection is treated as "Attio has nothing to say about tags"
    # so an unprovisioned workspace never wipes the tags captured at the event.
    if incoming_tags:
        merged = _merged_tags(lead.tags, incoming_tags, _tag_definitions(lead.workspace_id))
        if merged != (lead.tags or []):
            lead.tags = merged
            changed.append("tags")

        is_decision_maker = TAG_DECISION_MAKER in incoming_tags
        if lead.decision_maker != is_decision_maker:
            lead.decision_maker = is_decision_maker
            changed.append("decision_maker")
        if is_decision_maker and lead.decision_role != "decision_maker":
            lead.decision_role = "decision_maker"
            changed.append("decision_role")
        elif not is_decision_maker and lead.decision_role == "decision_maker":
            lead.decision_role = ""
            changed.append("decision_role")

    notes = (custom.get(EVENT_CONVERSATION_NOTES) or "").strip()
    if notes and notes != conversation_notes_for(lead) and notes != _numbered_notes_for(lead):
        # The push sends the latest note, so a different value was written or
        # edited in Attio. It joins the notes thread as the newest note - which
        # is exactly what the next push sends back, so it does not bounce. The
        # numbered check skips values pushed by the old all-notes format.
        from apps.leads.models.note import LeadNote

        LeadNote.objects.create(lead=lead, body=notes)
        existing = (lead.notes or "").strip()
        if notes not in existing:
            lead.notes = f"{existing}\n\n{notes}" if existing else notes
            changed.append("notes")

    follow_up = _parse_follow_up(
        custom.get(NEXT_FOLLOW_UP_DATE) or "", _follow_up_timezone(lead)
    )
    if follow_up is not None:
        current = lead.next_follow_up_date
        # A date-only value carries no time, so it only counts as a change when
        # the day itself moved - otherwise a workspace still on the old date
        # attribute would knock the time back to midnight on every sync.
        if _is_date_only(custom.get(NEXT_FOLLOW_UP_DATE) or ""):
            moved = current is None or _local_date(current) != _local_date(follow_up)
        else:
            moved = current != follow_up
        if moved:
            lead.next_follow_up_date = follow_up
            changed.append("next_follow_up_date")

    return changed
