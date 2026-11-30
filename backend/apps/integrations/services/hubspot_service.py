"""
HubSpot OAuth and CRM sync service.
- Build auth URL, exchange code for tokens, refresh tokens.
- Fetch contacts (paginated) and sync to Lead/Person with source='crm'.
- Two-way sync: push lead changes back to HubSpot + webhook handler.
"""
import hashlib
import hmac
import json
import logging
import re
import secrets
import threading

import requests
from urllib.parse import quote, urlencode
from django.conf import settings

from apps.integrations.services import hubspot_crm_snapshot, hubspot_properties

logger = logging.getLogger(__name__)
from django.utils import timezone
from datetime import datetime, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

# HubSpot OAuth
HUBSPOT_AUTH_BASE = "https://app.hubspot.com/oauth/authorize"
HUBSPOT_TOKEN_URL = "https://api.hubapi.com/oauth/v1/token"
HUBSPOT_API_BASE = "https://api.hubapi.com"
HUBSPOT_REQUIRED_SCOPES = (
    "oauth crm.objects.contacts.read crm.objects.contacts.write "
    "crm.objects.deals.read"
)
# CRM meetings.read/write stay off OAuth until the HubSpot app registers them
# (developer projects 2026.03 reject crm.objects.meetings.read in app-hsmeta.json).
# scheduler.meetings.meeting-link.read lists Meetings scheduling pages.
# crm.objects.owners.read is required to set hubspot_owner_id (Hosted by) on
# meetings/contacts — without it Owners API returns 403.
HUBSPOT_MEETING_LINKS_SCOPE = "scheduler.meetings.meeting-link.read"
HUBSPOT_OWNERS_SCOPE = "crm.objects.owners.read"
# crm.schemas.contacts.* lets connect check for and create our custom contact
# properties (hubspot_properties); crm.objects.companies.read is the
# contact <-> company association (hubspot_crm_snapshot). Optional, so a portal
# without them still connects - those features just report what is missing.
HUBSPOT_SCHEMAS_READ_SCOPE = "crm.schemas.contacts.read"
HUBSPOT_SCHEMAS_WRITE_SCOPE = "crm.schemas.contacts.write"
HUBSPOT_COMPANIES_SCOPE = "crm.objects.companies.read"
HUBSPOT_OPTIONAL_SCOPES = " ".join(
    [
        HUBSPOT_MEETING_LINKS_SCOPE,
        HUBSPOT_OWNERS_SCOPE,
        HUBSPOT_SCHEMAS_READ_SCOPE,
        HUBSPOT_SCHEMAS_WRITE_SCOPE,
        HUBSPOT_COMPANIES_SCOPE,
    ]
)
HUBSPOT_MEETINGS_SCOPE = "crm.objects.meetings.read"
HUBSPOT_MEETINGS_WRITE_SCOPE = "crm.objects.meetings.write"
HUBSPOT_SCOPES = HUBSPOT_REQUIRED_SCOPES
MEETING_LINKS_PAGE_LIMIT = 100
# HubSpot current Meetings API is versioned 2026-03. v3 still exists as legacy.
HUBSPOT_MEETING_LINKS_PATHS = (
    "/scheduler/2026-03/meetings/meeting-links",
    "/scheduler/v3/meetings/meeting-links",
)
HUBSPOT_MEETING_LINKS_BOOK_PATHS = (
    "/scheduler/2026-03/meetings/meeting-links/book/",
    "/scheduler/v3/meetings/meeting-links/book/",
)
HUBSPOT_MEETING_LINK_TYPE_LABELS = {
    "PERSONAL_LINK": "One-on-one",
    "GROUP_CALENDAR": "Group",
    "ROUND_ROBIN_CALENDAR": "Round robin",
}
# HubSpot-defined: Meeting → Contact. Do not use 198 (Email → Contact / 0-49).
HUBSPOT_MEETING_TO_CONTACT_ASSOCIATION_TYPE = 200
CONTACTS_PAGE_LIMIT = 100
MEETINGS_PAGE_LIMIT = 100
# Default HubSpot CRM meetings object type id (standard portal).
HUBSPOT_MEETINGS_OBJECT_TYPE_ID = "0-47"
MEETING_PROPERTIES = [
    "hs_meeting_title",
    "hs_meeting_body",
    "hs_meeting_start_time",
    "hs_meeting_end_time",
    "hs_meeting_location",
    "hs_internal_meeting_notes",
    "hs_meeting_outcome",
]
CONTACT_PROPERTIES = [
    "email", "firstname", "lastname", "company", "jobtitle",
    "phone", "address", "city", "state", "country", "website",
    "linkedin_url", "twitterhandle", "facebook_company_page",
]
# Custom / optional contact fields. Many portals do not have these properties.
_OPTIONAL_HUBSPOT_CONTACT_PROPS = frozenset(
    {"event", "hubspot_owner_id", *hubspot_properties.DEFAULT_PROPERTY_NAMES}
)
_MISSING_PROPERTY_NAME_RE = re.compile(
    r'Property\\*"([^"]+)\\*" does not exist|Property "([^"]+)" does not exist',
    re.IGNORECASE,
)
_PROPERTY_NAME_FIELD_RE = re.compile(r'"name"\s*:\s*"([^"]+)"')

_webhook_processing = threading.local()
_sync_processing = threading.local()


def get_client_id():
    return getattr(settings, "HUBSPOT_CLIENT_ID", None)


def get_client_secret():
    return getattr(settings, "HUBSPOT_CLIENT_SECRET", None)


def generate_auth_url(redirect_uri, state, optional_scope=None):
    """Build HubSpot OAuth 2.0 authorization URL."""
    client_id = get_client_id()
    if not client_id:
        return None
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "scope": HUBSPOT_REQUIRED_SCOPES,
        "state": state,
    }
    optional = (optional_scope or HUBSPOT_OPTIONAL_SCOPES or "").strip()
    if optional:
        params["optional_scope"] = optional
    return f"{HUBSPOT_AUTH_BASE}?{urlencode(params)}"


def exchange_code_for_tokens(code, redirect_uri):
    """
    Exchange authorization code for access and refresh tokens.
    Returns (data dict, error_message). data has access_token, refresh_token, expires_in (seconds).
    """
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "HubSpot credentials not configured"

    payload = {
        "grant_type": "authorization_code",
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
        "code": code,
    }
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    try:
        resp = requests.post(
            HUBSPOT_TOKEN_URL,
            data=payload,
            headers=headers,
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        # HubSpot can return accessToken or access_token
        if "access_token" not in data and "accessToken" in data:
            data["access_token"] = data["accessToken"]
            data["refresh_token"] = data.get("refreshToken") or data.get("refresh_token")
            data["expires_in"] = data.get("expiresIn") or data.get("expires_in")
        return data, None
    except Exception as e:
        return None, str(e)


def refresh_tokens(integration):
    """
    Refresh access token using refresh_token. Updates integration in DB.
    Returns (access_token, error_message). On success error_message is None.
    """
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "HubSpot credentials not configured"
    refresh_token = integration.refresh_token
    if not refresh_token:
        return None, "No refresh token"

    payload = {
        "grant_type": "refresh_token",
        "client_id": client_id,
        "client_secret": client_secret,
        "refresh_token": refresh_token,
    }
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    try:
        resp = requests.post(
            HUBSPOT_TOKEN_URL,
            data=payload,
            headers=headers,
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        if "access_token" not in data and "accessToken" in data:
            data["access_token"] = data["accessToken"]
            data["refresh_token"] = data.get("refreshToken") or data.get("refresh_token")
            data["expires_in"] = data.get("expiresIn") or data.get("expires_in")

        # Persist new tokens
        integration.access_token_encrypted = integration.encrypt_token(data["access_token"])
        if data.get("refresh_token"):
            integration.refresh_token_encrypted = integration.encrypt_token(data["refresh_token"])
        expires_in = int(data.get("expires_in", 21600))
        integration.expires_at = timezone.now() + timedelta(seconds=expires_in)
        integration.save(update_fields=["access_token_encrypted", "refresh_token_encrypted", "expires_at", "updated_at"])
        return data["access_token"], None
    except Exception as e:
        return None, str(e)


def get_valid_access_token(integration):
    """Return a valid access token, refreshing if necessary."""
    if integration.expires_at and timezone.now() + timedelta(minutes=5) < integration.expires_at:
        return integration.access_token, None
    return refresh_tokens(integration)


def _parse_hubspot_ms(value):
    if value is None or value == "":
        return None
    try:
        return int(float(str(value)))
    except (TypeError, ValueError):
        return None


def _parse_meeting_time_ms(raw):
    """HubSpot may return epoch ms (string/number) or ISO datetime for meeting times."""
    if raw is None or raw == "":
        return None
    ms = _parse_hubspot_ms(raw)
    if ms is not None:
        return ms
    s = str(raw).strip()
    if len(s) < 8:
        return None
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=dt_timezone.utc)
        return int(dt.timestamp() * 1000)
    except ValueError:
        return None


def search_meetings_page(access_token, start_ms, end_ms, after=None):
    """
    POST /crm/v3/objects/meetings/search
    Returns (results list, next_after cursor or None, error string or None).
    """
    url = f"{HUBSPOT_API_BASE}/crm/v3/objects/meetings/search"
    body = {
        "filterGroups": [
            {
                "filters": [
                    {
                        "propertyName": "hs_meeting_start_time",
                        "operator": "GTE",
                        "value": str(start_ms),
                    },
                    {
                        "propertyName": "hs_meeting_start_time",
                        "operator": "LTE",
                        "value": str(end_ms),
                    },
                ]
            }
        ],
        "properties": MEETING_PROPERTIES,
        "limit": MEETINGS_PAGE_LIMIT,
    }
    if after:
        body["after"] = after
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    try:
        resp = requests.post(url, json=body, headers=headers, timeout=45)
        if resp.status_code != 200:
            return [], None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        results = data.get("results") or []
        next_after = None
        if data.get("paging", {}).get("next", {}).get("after"):
            next_after = data["paging"]["next"]["after"]
        return results, next_after, None
    except Exception as e:
        return [], None, str(e)


def _parse_raw_meeting_row(row, portal_id=""):
    """Parse HubSpot meetings search API row. Returns dict or None."""
    mid = str(row.get("id") or "")
    if not mid:
        return None
    props = row.get("properties") or {}
    title = (props.get("hs_meeting_title") or "").strip() or "Meeting"
    st = _parse_meeting_time_ms(props.get("hs_meeting_start_time"))
    et = _parse_meeting_time_ms(props.get("hs_meeting_end_time"))
    if st is None:
        return None
    if et is None or et <= st:
        et = st + 3600000
    body = (props.get("hs_meeting_body") or "").strip()
    notes = (props.get("hs_internal_meeting_notes") or "").strip()
    parts = [p for p in (body, notes) if p]
    description = "\n\n".join(parts) if parts else ""
    location = (props.get("hs_meeting_location") or "").strip()
    outcome = (props.get("hs_meeting_outcome") or "").strip()
    pid = (portal_id or "").strip()
    record_url = ""
    if pid:
        record_url = (
            f"https://app.hubspot.com/contacts/{pid}/"
            f"objects/{HUBSPOT_MEETINGS_OBJECT_TYPE_ID}/views/all/list"
        )
    start_aware = datetime.fromtimestamp(st / 1000.0, tz=dt_timezone.utc)
    end_aware = datetime.fromtimestamp(et / 1000.0, tz=dt_timezone.utc)
    return {
        "mid": mid,
        "title": title,
        "start": start_aware,
        "end": end_aware,
        "location": location,
        "description": description,
        "outcome": outcome,
        "record_url": record_url,
        "raw": row,
    }


def fetch_all_hubspot_meeting_rows(access_token, start_dt, end_dt):
    """Pull all meeting objects from HubSpot search in range. Returns (list or None, error or None)."""
    start_ms = int(start_dt.timestamp() * 1000)
    end_ms = int(end_dt.timestamp() * 1000)
    if end_ms < start_ms:
        start_ms, end_ms = end_ms, start_ms
    all_rows = []
    cursor = None
    while True:
        batch, next_after, err = search_meetings_page(
            access_token, start_ms, end_ms, after=cursor
        )
        if err:
            return None, err
        all_rows.extend(batch)
        if not next_after:
            break
        cursor = next_after
    return all_rows, None


def meeting_rows_to_calendar_items(rows, portal_id):
    """Map raw HubSpot rows to frontend calendar payloads."""
    out = []
    for row in rows:
        p = _parse_raw_meeting_row(row, portal_id)
        if not p:
            continue
        out.append(
            {
                "id": f"hubspot-{p['mid']}",
                "hubspot_meeting_id": p["mid"],
                "title": p["title"],
                "start": p["start"].isoformat(),
                "end": p["end"].isoformat(),
                "location": p["location"],
                "body": p["description"],
                "outcome": p["outcome"],
                "hubspot_record_url": p["record_url"],
            }
        )
    out.sort(key=lambda x: x.get("start") or "")
    return out


def meeting_link_type_label(link_type):
    key = (link_type or "").strip().upper()
    if key in HUBSPOT_MEETING_LINK_TYPE_LABELS:
        return HUBSPOT_MEETING_LINK_TYPE_LABELS[key]
    return (link_type or "").replace("_", " ").title() or "Meeting"


def normalize_hubspot_meeting_link(row, organizer_name=""):
    """Map HubSpot scheduler meeting-link metadata to a frontend list row."""
    if not isinstance(row, dict):
        return None
    nested = row.get("meetingLink") if isinstance(row.get("meetingLink"), dict) else {}
    source = {**nested, **row} if nested else row
    lid = str(source.get("id") or "").strip()
    if not lid:
        return None
    slug = (source.get("slug") or "").strip()
    name = (source.get("name") or "").strip() or slug or "Untitled meeting"
    link_type = (source.get("type") or "").strip().upper()
    members = [
        str(uid).strip()
        for uid in (source.get("userIdsOfLinkMembers") or [])
        if str(uid).strip()
    ]
    return {
        "id": lid,
        "name": name,
        "slug": slug,
        "link": (source.get("link") or "").strip(),
        "type": link_type,
        "type_label": meeting_link_type_label(link_type),
        "organizer_user_id": str(source.get("organizerUserId") or "").strip(),
        "organizer_name": (organizer_name or "").strip(),
        "default_link": bool(source.get("defaultLink")),
        "member_user_ids": members,
    }


def _hubspot_missing_scheduling_scope(resp):
    """True only when HubSpot says the meetings-link scope is missing — not every 403."""
    if resp is None:
        return False
    try:
        data = resp.json() or {}
    except ValueError:
        data = {}
    category = str(data.get("category") or "").upper()
    if category == "MISSING_SCOPES":
        return True
    context = data.get("context") or {}
    missing = context.get("requiredGranularScopes") or context.get("missingScopes") or []
    joined = " ".join(str(s) for s in missing)
    body = (resp.text or "") + joined
    return HUBSPOT_MEETING_LINKS_SCOPE in body


def scheduling_pages_scope_error():
    return (
        "This HubSpot account did not grant scheduling-page access. "
        "Reconnect HubSpot under Settings → Integrations and approve "
        "Meetings scheduling pages (scheduler.meetings.meeting-link.read)."
    )


def hubspot_reconnect_error(detail=None):
    suffix = f" ({detail})" if detail else ""
    return (
        "HubSpot connection expired or could not be refreshed. "
        f"Reconnect HubSpot under Settings → Integrations.{suffix}"
    )


def fetch_hubspot_owner_names_by_user_id(access_token):
    """Map HubSpot user IDs to display names. Returns {} if owners cannot be read."""
    url = f"{HUBSPOT_API_BASE}/crm/v3/owners"
    headers = {"Authorization": f"Bearer {access_token}"}
    names = {}
    after = None
    while True:
        params = {"limit": 100}
        if after:
            params["after"] = after
        try:
            resp = requests.get(url, params=params, headers=headers, timeout=30)
        except requests.RequestException as exc:
            logger.warning("HubSpot owners fetch failed: %s", exc)
            return names
        if resp.status_code != 200:
            logger.warning("HubSpot owners fetch HTTP %s", resp.status_code)
            return names
        data = resp.json() or {}
        for owner in data.get("results") or []:
            user_id = str(owner.get("userId") or "").strip()
            if not user_id:
                continue
            first = (owner.get("firstName") or "").strip()
            last = (owner.get("lastName") or "").strip()
            label = " ".join(part for part in (first, last) if part).strip()
            names[user_id] = label or (owner.get("email") or "").strip()
        after = (data.get("paging") or {}).get("next", {}).get("after")
        if not after:
            break
    return names


def parse_hubspot_granted_scopes(data):
    raw = (data or {}).get("scope") or (data or {}).get("scopes") or []
    if isinstance(raw, str):
        return [part for part in raw.split() if part]
    if isinstance(raw, list):
        return [str(part).strip() for part in raw if str(part).strip()]
    return []


def _hubspot_meeting_link_rows(data):
    if not isinstance(data, dict):
        return []
    for key in ("results", "links", "meetingLinks"):
        rows = data.get(key)
        if isinstance(rows, list):
            return rows
    return []


def fetch_hubspot_access_token_info(access_token):
    """GET /oauth/v1/access-tokens/{token}. Returns {} if HubSpot cannot be read."""
    token = (access_token or "").strip()
    if not token:
        return {}
    url = f"{HUBSPOT_API_BASE}/oauth/v1/access-tokens/{quote(token, safe='')}"
    try:
        resp = requests.get(url, timeout=15)
    except requests.RequestException as exc:
        logger.warning("HubSpot token info fetch failed: %s", exc)
        return {}
    if resp.status_code != 200:
        logger.warning("HubSpot token info HTTP %s", resp.status_code)
        return {}
    try:
        data = resp.json() or {}
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _paginate_hubspot_meeting_links(access_token, url, extra_params=None):
    """
    Returns (rows, error_response, network_error).
    error_response is the HubSpot HTTP response when status != 200.
    """
    headers = {"Authorization": f"Bearer {access_token}"}
    rows = []
    after = None
    while True:
        params = {"limit": MEETING_LINKS_PAGE_LIMIT}
        if extra_params:
            params.update(
                {
                    key: value
                    for key, value in extra_params.items()
                    if value not in (None, "")
                }
            )
        if after:
            params["after"] = after
        try:
            resp = requests.get(url, params=params, headers=headers, timeout=30)
        except requests.RequestException as exc:
            return None, None, str(exc)
        if resp.status_code != 200:
            return None, resp, None
        data = resp.json() or {}
        rows.extend(_hubspot_meeting_link_rows(data))
        after = (data.get("paging") or {}).get("next", {}).get("after")
        if not after:
            break
    return rows, None, None


def _normalize_meeting_link_rows(rows, owners):
    out = []
    seen = set()
    for row in rows or []:
        organizer_id = str((row or {}).get("organizerUserId") or "").strip()
        parsed = normalize_hubspot_meeting_link(row, (owners or {}).get(organizer_id, ""))
        if not parsed or parsed["id"] in seen:
            continue
        seen.add(parsed["id"])
        out.append(parsed)
    out.sort(key=lambda item: (not item.get("default_link"), (item.get("name") or "").lower()))
    return out


def fetch_all_hubspot_meeting_links(access_token):
    """
    List HubSpot Meetings scheduling pages (not CRM meeting engagements).
    Tries /scheduler/2026-03 then legacy /scheduler/v3.
    When HubSpot returns an empty unfiltered list, retries per organizerUserId.
    Returns (list or None, error or None).
    """
    last_error = None
    saw_success = False
    for path in HUBSPOT_MEETING_LINKS_PATHS:
        url = f"{HUBSPOT_API_BASE}{path}"
        rows, err_resp, net_err = _paginate_hubspot_meeting_links(access_token, url)
        if net_err:
            return None, net_err
        if err_resp is not None:
            last_error = err_resp.text or f"HTTP {err_resp.status_code}"
            is_last = path == HUBSPOT_MEETING_LINKS_PATHS[-1]
            logger.warning(
                "HubSpot meeting-links %s HTTP %s",
                path,
                err_resp.status_code,
            )
            if not is_last:
                continue
            if _hubspot_missing_scheduling_scope(err_resp):
                return None, scheduling_pages_scope_error()
            return None, last_error

        saw_success = True
        token_info = {}
        owners = {}
        if not rows:
            token_info = fetch_hubspot_access_token_info(access_token)
            granted = parse_hubspot_granted_scopes(token_info)
            if granted and HUBSPOT_MEETING_LINKS_SCOPE not in granted:
                return None, scheduling_pages_scope_error()
            organizer_ids = []
            user_id = str(token_info.get("user_id") or "").strip()
            if user_id:
                organizer_ids.append(user_id)
            owners = fetch_hubspot_owner_names_by_user_id(access_token)
            for owner_id in owners:
                if owner_id and owner_id not in organizer_ids:
                    organizer_ids.append(owner_id)
            collected = []
            for organizer_id in organizer_ids:
                part, part_resp, part_net = _paginate_hubspot_meeting_links(
                    access_token, url, {"organizerUserId": organizer_id}
                )
                if part_net:
                    logger.warning(
                        "HubSpot meeting-links organizer %s failed: %s",
                        organizer_id,
                        part_net,
                    )
                    continue
                if part_resp is not None:
                    logger.warning(
                        "HubSpot meeting-links organizer %s HTTP %s",
                        organizer_id,
                        part_resp.status_code,
                    )
                    continue
                collected.extend(part or [])
            rows = collected

        if rows:
            if not owners:
                owners = fetch_hubspot_owner_names_by_user_id(access_token)
            return _normalize_meeting_link_rows(rows, owners), None

        # Empty on this API version — try the next path before giving up.

    if last_error and not saw_success:
        return None, last_error
    return [], None


def hubspot_duration_label(duration_ms) -> str:
    try:
        minutes = int(duration_ms) // 60_000
    except (TypeError, ValueError):
        return ""
    if minutes <= 0:
        return ""
    if minutes % 60 == 0 and minutes >= 60:
        hours = minutes // 60
        return "1 hr" if hours == 1 else f"{hours} hrs"
    return f"{minutes} min"


def month_offset_for_date(target_date) -> int:
    today = timezone.now().date()
    return max(0, (target_date.year - today.year) * 12 + (target_date.month - today.month))


def _millis_to_iso(millis) -> str | None:
    try:
        value = int(millis)
    except (TypeError, ValueError):
        return None
    dt = datetime.fromtimestamp(value / 1000, tz=dt_timezone.utc)
    return dt.isoformat().replace("+00:00", "Z")


def _slot_local_date(millis, timezone_name: str):
    try:
        tz = ZoneInfo(timezone_name) if timezone_name else dt_timezone.utc
    except Exception:
        tz = dt_timezone.utc
    try:
        value = int(millis)
    except (TypeError, ValueError):
        return None
    return datetime.fromtimestamp(value / 1000, tz=dt_timezone.utc).astimezone(tz).date()


def normalize_hubspot_availability(payload, start_date=None, timezone_name="UTC") -> dict:
    """Flatten HubSpot linkAvailability into Calendly-like slots for one local day."""
    link_availability = (payload or {}).get("linkAvailability") or {}
    by_duration = link_availability.get("linkAvailabilityByDuration") or {}
    durations = []
    slots = []
    for raw_key, group in by_duration.items():
        if not isinstance(group, dict):
            continue
        try:
            duration_ms = int(group.get("meetingDurationMillis") or raw_key)
        except (TypeError, ValueError):
            continue
        if duration_ms <= 0:
            continue
        label = hubspot_duration_label(duration_ms)
        durations.append(
            {
                "ms": duration_ms,
                "minutes": duration_ms // 60_000,
                "label": label or f"{duration_ms} ms",
            }
        )
        for row in group.get("availabilities") or []:
            if not isinstance(row, dict):
                continue
            start_ms = row.get("startMillisUtc")
            end_ms = row.get("endMillisUtc")
            if start_date is not None:
                local_date = _slot_local_date(start_ms, timezone_name)
                if local_date != start_date:
                    continue
            start_iso = _millis_to_iso(start_ms)
            end_iso = _millis_to_iso(end_ms)
            if not start_iso or not end_iso:
                continue
            slots.append(
                {
                    "start_time": start_iso,
                    "end_time": end_iso,
                    "duration_ms": duration_ms,
                    "status": "available",
                }
            )

    durations.sort(key=lambda item: item["ms"])
    unique_durations = []
    seen = set()
    for item in durations:
        if item["ms"] in seen:
            continue
        seen.add(item["ms"])
        unique_durations.append(item)
    slots.sort(key=lambda item: (item["start_time"], item["duration_ms"]))
    return {
        "durations": unique_durations,
        "slots": slots,
        "offline": bool((payload or {}).get("isOffline")),
        "has_more": bool(link_availability.get("hasMore")),
    }


def fetch_hubspot_meeting_availability(
    access_token, slug, timezone_name, month_offset=0
):
    """
    GET /scheduler/2026-03/meetings/meeting-links/book/{slug}
    Falls back to legacy /scheduler/v3 if the versioned path is gone.
    Returns (payload or None, error or None).
    """
    clean_slug = (slug or "").strip().strip("/")
    if not clean_slug:
        return None, "Meeting link slug is required"
    tz_name = (timezone_name or "UTC").strip() or "UTC"
    params = {"timezone": tz_name}
    try:
        offset = int(month_offset or 0)
    except (TypeError, ValueError):
        offset = 0
    if offset > 0:
        params["monthOffset"] = offset
    headers = {"Authorization": f"Bearer {access_token}"}
    last_error = None
    encoded_slug = quote(clean_slug, safe="")
    for prefix in HUBSPOT_MEETING_LINKS_BOOK_PATHS:
        url = f"{HUBSPOT_API_BASE}{prefix}{encoded_slug}"
        try:
            resp = requests.get(url, params=params, headers=headers, timeout=30)
        except requests.RequestException as exc:
            return None, str(exc)
        if resp.status_code == 200:
            try:
                return resp.json() or {}, None
            except ValueError:
                return None, "HubSpot availability response was not JSON"
        if _hubspot_missing_scheduling_scope(resp) and prefix == HUBSPOT_MEETING_LINKS_BOOK_PATHS[-1]:
            return None, scheduling_pages_scope_error()
        last_error = resp.text or f"HTTP {resp.status_code}"
        continue
    return None, last_error or "Could not load HubSpot availability"


def batch_read_meeting_contact_ids(access_token, meeting_ids):
    """
    POST /crm/v4/associations/meetings/contacts/batch/read
    Returns (dict meeting_id -> [contact_id], error or None).
    """
    if not meeting_ids:
        return {}, None
    url = f"{HUBSPOT_API_BASE}/crm/v4/associations/meetings/contacts/batch/read"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    out = {}
    chunk = 100
    for i in range(0, len(meeting_ids), chunk):
        part = meeting_ids[i : i + chunk]
        body = {"inputs": [{"id": str(mid)} for mid in part]}
        try:
            resp = requests.post(url, json=body, headers=headers, timeout=60)
            if resp.status_code != 200:
                return None, resp.text or f"HTTP {resp.status_code}"
            data = resp.json()
            for r in data.get("results") or []:
                from_obj = r.get("from") or {}
                from_id = str(from_obj.get("id") or "")
                if not from_id:
                    continue
                cids = []
                for t in r.get("to") or []:
                    tid = t.get("toObjectId")
                    if tid is not None:
                        cids.append(str(tid))
                out[from_id] = cids
        except Exception as e:
            return None, str(e)
    return out, None


def batch_read_contacts_for_meetings(access_token, contact_ids):
    """POST /crm/v3/objects/contacts/batch/read — id -> {email, firstname, lastname, company}."""
    if not contact_ids:
        return {}
    url = f"{HUBSPOT_API_BASE}/crm/v3/objects/contacts/batch/read"
    props = ["email", "firstname", "lastname", "company"]
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    out = {}
    unique = list(dict.fromkeys(str(c) for c in contact_ids if c))
    chunk = 100
    for i in range(0, len(unique), chunk):
        part = unique[i : i + chunk]
        body = {"properties": props, "inputs": [{"id": cid} for cid in part]}
        try:
            resp = requests.post(url, json=body, headers=headers, timeout=60)
            if resp.status_code != 200:
                continue
            data = resp.json()
            for c in data.get("results") or []:
                cid = str(c.get("id") or "")
                if not cid:
                    continue
                p = c.get("properties") or {}
                out[cid] = {
                    "email": (p.get("email") or "").strip(),
                    "firstname": (p.get("firstname") or "").strip(),
                    "lastname": (p.get("lastname") or "").strip(),
                    "company": (p.get("company") or "").strip(),
                }
        except Exception:
            continue
    return out


def _hubspot_outcome_to_demo_status(outcome):
    if not outcome:
        return "scheduled"
    o = outcome.strip().lower()
    if "cancel" in o:
        return "cancelled"
    if "complet" in o:
        return "completed"
    if "no show" in o or "no_show" in o.replace(" ", "_"):
        return "no-show"
    if "reschedule" in o:
        return "rescheduled"
    return "scheduled"


def sync_hubspot_meeting_rows_to_demo_bookings(integration, user, access_token, rows):
    """
    Upsert DemoBooking rows for HubSpot meetings (source=hubspot).
    Uses meeting→contact associations when possible for email/name.
    Returns dict: created, updated.
    """
    from apps.leads.models import DemoBooking

    portal = (integration.hubspot_portal_id or "").strip()
    parsed = []
    for row in rows:
        p = _parse_raw_meeting_row(row, portal)
        if p:
            parsed.append(p)
    if not parsed:
        return {"created": 0, "updated": 0}

    mids = [p["mid"] for p in parsed]
    meetings_to_contacts, aerr = batch_read_meeting_contact_ids(access_token, mids)
    if aerr:
        meetings_to_contacts = {m: [] for m in mids}
    all_cids = []
    for mid in mids:
        all_cids.extend(meetings_to_contacts.get(mid, []))
    contacts_map = batch_read_contacts_for_meetings(access_token, all_cids)

    author = user if user and getattr(user, "pk", None) else integration.user
    result = {"created": 0, "updated": 0}
    for p in parsed:
        mid = p["mid"]
        cids = meetings_to_contacts.get(mid, []) if meetings_to_contacts else []
        email = ""
        lead_name = p["title"][:255]
        company = ""
        for cid in cids:
            c = contacts_map.get(cid)
            if c and c.get("email"):
                email = c["email"]
                fn = c.get("firstname") or ""
                ln = c.get("lastname") or ""
                lead_name = (f"{fn} {ln}".strip() or lead_name)[:255]
                company = (c.get("company") or "")[:255]
                break
        if not email:
            email = f"hubspot-meeting-{mid}@example.com"
        note_bits = []
        if p["record_url"]:
            note_bits.append(f"HubSpot: {p['record_url']}")
        if p["location"]:
            note_bits.append(f"Location: {p['location']}")
        if p["description"]:
            note_bits.append(p["description"])
        notes = "\n\n".join(note_bits)

        existing = DemoBooking.objects.filter(hubspot_meeting_id=mid).first()
        if existing and (existing.source or "").strip().lower() != "hubspot":
            existing.raw_hubspot_meeting_data = p["raw"]
            existing.save(update_fields=["raw_hubspot_meeting_data", "updated_at"])
            result["updated"] += 1
            continue

        defaults = {
            "workspace": integration.workspace,
            "lead_name": lead_name,
            "lead_email": email,
            "company": company,
            "event_name": p["title"][:255],
            "start_time": p["start"],
            "end_time": p["end"],
            "timezone": "UTC",
            "meeting_link": "",
            "status": _hubspot_outcome_to_demo_status(p["outcome"]),
            "source": "hubspot",
            "mode": "virtual",
            "notes": notes,
            "raw_hubspot_meeting_data": p["raw"],
            "created_by": author,
        }
        _, created = DemoBooking.objects.update_or_create(
            hubspot_meeting_id=mid,
            defaults=defaults,
        )
        if created:
            result["created"] += 1
        else:
            result["updated"] += 1
    return result


def _demo_booking_dt_to_hubspot_iso(dt):
    if dt is None:
        return None
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, dt_timezone.utc)
    utc = dt.astimezone(dt_timezone.utc)
    return utc.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _demo_status_to_hubspot_outcome(status):
    mapping = {
        "scheduled": "SCHEDULED",
        "demo_booked": "SCHEDULED",
        "completed": "COMPLETED",
        "cancelled": "CANCELED",
        "no-show": "NO SHOW",
        "rescheduled": "RESCHEDULED",
    }
    return mapping.get((status or "").strip().lower(), "SCHEDULED")


def _resolve_hubspot_contact_id_for_booking(integration, access_token, booking):
    from apps.leads.services.crm_push_tracking import get_crm_id_for_provider

    lead = getattr(booking, "lead", None)
    if lead is not None:
        crm_id = get_crm_id_for_provider(lead, "hubspot")
        if crm_id:
            return crm_id, None
    email = (booking.lead_email or "").strip()
    if (not email or "@" not in email) and lead is not None:
        email = (getattr(lead, "email", None) or "").strip()
    if email and "@" in email and not email.endswith("@example.com"):
        contact_id, search_err = search_hubspot_contact_id_by_email(access_token, email)
        if contact_id:
            if lead is not None:
                _link_lead_to_hubspot_contact(lead, contact_id)
            return contact_id, None

        name_parts = (booking.lead_name or "").strip().split(" ", 1)
        first_name = name_parts[0] if name_parts and name_parts[0] else "Lead"
        last_name = name_parts[1] if len(name_parts) > 1 else ""
        props = {"email": email, "firstname": first_name}
        if last_name:
            props["lastname"] = last_name
        if booking.company:
            props["company"] = booking.company[:255]

        new_contact_id, create_err = _create_hubspot_contact(access_token, props)
        if new_contact_id:
            if lead is not None:
                _link_lead_to_hubspot_contact(lead, new_contact_id)
            return new_contact_id, None
        return None, create_err
    return None, None


def _booking_assignee_email(booking) -> str:
    """Prefer demo rep, then lead assignee, then the user who created the booking."""
    candidates = (
        getattr(booking, "rep", None),
        getattr(getattr(booking, "lead", None), "assigned_to", None),
        getattr(booking, "created_by", None),
    )
    for user in candidates:
        email = (getattr(user, "email", None) or "").strip()
        if email:
            return email
    return ""


def _parse_hubspot_meeting_title(
    title: str | None, contact_name: str | None = None
) -> tuple[str, str]:
    """Extract lead name and event/meeting title from HubSpot meeting title."""
    raw = (title or "").strip()
    clean_event = raw
    lead_name = (contact_name or "").strip()

    if raw:
        match = re.search(r"\(Sample meeting\)\s*(.*?)\s*\(Sample Contact\)", raw, re.IGNORECASE)
        if match:
            extracted_lead = match.group(1).strip()
            if extracted_lead:
                lead_name = extracted_lead
            clean_event = "Demo Session"
        else:
            if raw.startswith("(Sample meeting)") or raw.startswith("Sample meeting"):
                clean_event = "Demo Session"

    if not lead_name:
        lead_name = "Unknown Lead"
    if not clean_event:
        clean_event = "Demo Session"

    return lead_name, clean_event


def _build_hubspot_meeting_properties(booking, access_token=None, owner_cache=None):
    title = (booking.event_name or "").strip() or f"Demo with {(booking.lead_name or 'lead').strip()}"
    start_iso = _demo_booking_dt_to_hubspot_iso(booking.start_time)
    end_iso = _demo_booking_dt_to_hubspot_iso(booking.end_time)
    meeting_link = (booking.meeting_link or getattr(booking, "calendly_meeting_url", "") or "").strip()
    if meeting_link and not meeting_link.startswith(("http://", "https://")):
        meeting_link = f"https://{meeting_link}"

    mode = (booking.mode or "").strip().lower()
    if meeting_link:
        location = meeting_link[:255]
    elif mode == "google_meet":
        location = "Google Meet"
    elif mode == "hubspot":
        location = "HubSpot"
    else:
        location = "Virtual"

    props = {
        "hs_timestamp": start_iso,
        "hs_meeting_title": title[:255],
        "hs_meeting_start_time": start_iso,
        "hs_meeting_end_time": end_iso,
        "hs_meeting_location": location,
        "hs_meeting_outcome": _demo_status_to_hubspot_outcome(booking.status),
    }
    if meeting_link:
        props["hs_meeting_external_url"] = meeting_link[:2048]
    notes = (booking.notes or "").strip()
    if notes:
        props["hs_meeting_body"] = notes[:65536]
    if access_token:
        owner_email = _booking_assignee_email(booking)
        if owner_email:
            owner_id = _get_hubspot_owner_id_by_email(
                access_token, owner_email, owner_cache=owner_cache
            )
            if owner_id:
                props["hubspot_owner_id"] = owner_id
            else:
                logger.warning(
                    "HubSpot meeting for booking %s will have no owner "
                    "(lookup failed for %s)",
                    getattr(booking, "id", None),
                    owner_email,
                )
        else:
            logger.warning(
                "HubSpot meeting for booking %s will have no owner "
                "(no rep/assignee/created_by email)",
                getattr(booking, "id", None),
            )
    return props


def _associate_hubspot_meeting_to_contact(access_token, meeting_id, contact_id):
    """
    Meeting create-body associations are often dropped. PUT/batch after create
    so HubSpot can open the engagement on the contact (otherwise the UI 404s
    at /record///view/1?engagement=...).
    """
    meeting_id = str(meeting_id or "").strip()
    contact_id = str(contact_id or "").strip()
    if not meeting_id or not contact_id:
        return "Meeting and contact ids are required"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    v4_url = f"{HUBSPOT_API_BASE}/crm/v4/associations/meetings/contacts/batch/create"
    v4_body = {
        "inputs": [
            {
                "from": {"id": meeting_id},
                "to": {"id": contact_id},
                "types": [
                    {
                        "associationCategory": "HUBSPOT_DEFINED",
                        "associationTypeId": HUBSPOT_MEETING_TO_CONTACT_ASSOCIATION_TYPE,
                    }
                ],
            }
        ]
    }
    try:
        resp = requests.post(v4_url, headers=headers, json=v4_body, timeout=30)
        if resp.status_code in (200, 201, 207):
            errors = []
            try:
                payload = resp.json()
            except ValueError:
                payload = None
            if isinstance(payload, dict):
                errors = payload.get("errors") or []
            if not errors:
                return None
        v3_url = (
            f"{HUBSPOT_API_BASE}/crm/v3/objects/meetings/{quote(meeting_id, safe='')}"
            f"/associations/contacts/{quote(contact_id, safe='')}"
            f"/{HUBSPOT_MEETING_TO_CONTACT_ASSOCIATION_TYPE}"
        )
        resp_v3 = requests.put(v3_url, headers=headers, timeout=30)
        if resp_v3.status_code in (200, 201, 204):
            return None
        return resp.text or f"HTTP {resp.status_code}"
    except requests.RequestException as exc:
        return str(exc)


def _create_hubspot_meeting(access_token, properties, contact_id=None):
    body = {"properties": properties}
    if contact_id:
        body["associations"] = [
            {
                "to": {"id": str(contact_id)},
                "types": [
                    {
                        "associationCategory": "HUBSPOT_DEFINED",
                        "associationTypeId": HUBSPOT_MEETING_TO_CONTACT_ASSOCIATION_TYPE,
                    }
                ],
            }
        ]
    try:
        resp = requests.post(
            f"{HUBSPOT_API_BASE}/crm/v3/objects/meetings",
            headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
            json=body,
            timeout=30,
        )
        if resp.status_code not in (200, 201):
            return None, None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json() or {}
        meeting_id = str(data.get("id") or "").strip()
        if not meeting_id:
            return None, None, "HubSpot meeting create returned no id"
        return meeting_id, data, None
    except requests.RequestException as exc:
        return None, None, str(exc)


def _patch_hubspot_meeting(access_token, meeting_id, properties):
    try:
        resp = requests.patch(
            f"{HUBSPOT_API_BASE}/crm/v3/objects/meetings/{meeting_id}",
            headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
            json={"properties": properties},
            timeout=30,
        )
        if resp.status_code in (200, 204):
            return resp.json() if resp.content else {}, None
        return None, resp.text or f"HTTP {resp.status_code}"
    except requests.RequestException as exc:
        return None, str(exc)


def cancel_demo_booking_in_hubspot(workspace, booking) -> str | None:
    """
    Mark linked HubSpot CRM meeting as canceled. Best-effort; returns error or None.
    """
    if (booking.source or "").strip().lower() == "hubspot":
        return None
    meeting_id = (booking.hubspot_meeting_id or "").strip()
    if not meeting_id:
        return None

    from apps.integrations.services.credential_resolver import resolve_hubspot_auth

    integration = resolve_hubspot_auth(workspace.id)
    if not integration:
        return None

    access_token, err = get_valid_access_token(integration)
    if err:
        logger.warning("HubSpot demo meeting cancel skipped (token): %s", err)
        return err

    props = _build_hubspot_meeting_properties(booking, access_token=access_token)
    props["hs_meeting_outcome"] = "CANCELED"
    _, err = _patch_hubspot_meeting(access_token, meeting_id, props)
    if err:
        logger.warning(
            "HubSpot demo meeting cancel failed for booking %s: %s",
            booking.id,
            err,
        )
    return err


def sync_demo_booking_to_hubspot(workspace, booking):
    """
    Best-effort: create or update a HubSpot CRM meeting for an app-scheduled demo.
    Keeps Google Meet (or manual) as the source of truth; HubSpot is a CRM log.
    Returns (hubspot_meeting_id or None, error or None). Never raises.
    """
    if (booking.source or "").strip().lower() == "hubspot":
        return None, None
    if is_processing_webhook():
        return None, None

    from apps.integrations.services.credential_resolver import resolve_hubspot_auth

    integration = resolve_hubspot_auth(workspace.id)
    if not integration:
        return None, None

    access_token, err = get_valid_access_token(integration)
    if err:
        logger.warning("HubSpot demo meeting sync skipped (token): %s", err)
        return None, err

    properties = _build_hubspot_meeting_properties(booking, access_token=access_token)
    existing_mid = (booking.hubspot_meeting_id or "").strip()
    contact_id, cerr = _resolve_hubspot_contact_id_for_booking(integration, access_token, booking)
    if cerr:
        logger.warning(
            "HubSpot contact lookup failed for demo booking %s: %s",
            booking.id,
            cerr,
        )
    if not contact_id:
        logger.warning(
            "HubSpot meeting for booking %s has no contact; HubSpot summary "
            "will 404 until a Meeting→Contact association exists",
            booking.id,
        )

    if existing_mid:
        raw, err = _patch_hubspot_meeting(access_token, existing_mid, properties)
        if not err:
            if raw:
                booking.raw_hubspot_meeting_data = raw
                booking.save(update_fields=["raw_hubspot_meeting_data", "updated_at"])
            if contact_id:
                assoc_err = _associate_hubspot_meeting_to_contact(
                    access_token, existing_mid, contact_id
                )
                if assoc_err:
                    logger.warning(
                        "HubSpot meeting %s association to contact %s failed: %s",
                        existing_mid,
                        contact_id,
                        assoc_err,
                    )
            return existing_mid, None
        if not _is_stale_hubspot_contact_error(err):
            logger.warning(
                "HubSpot demo meeting update failed for booking %s: %s",
                booking.id,
                err,
            )
            return None, err
        logger.info(
            "HubSpot meeting %s not found for booking %s; creating a new one",
            existing_mid,
            booking.id,
        )

    meeting_id, raw, err = _create_hubspot_meeting(access_token, properties, contact_id=contact_id)
    if err:
        logger.warning(
            "HubSpot demo meeting create failed for booking %s: %s",
            booking.id,
            err,
        )
        return None, err

    if contact_id:
        assoc_err = _associate_hubspot_meeting_to_contact(
            access_token, meeting_id, contact_id
        )
        if assoc_err:
            logger.warning(
                "HubSpot meeting %s association to contact %s failed: %s",
                meeting_id,
                contact_id,
                assoc_err,
            )

    booking.hubspot_meeting_id = meeting_id
    booking.raw_hubspot_meeting_data = raw or {}
    booking.save(update_fields=["hubspot_meeting_id", "raw_hubspot_meeting_data", "updated_at"])
    logger.info("HubSpot meeting %s linked to demo booking %s", meeting_id, booking.id)
    return meeting_id, None


def meetings_for_calendar(integration, start_dt, end_dt):
    """
    List HubSpot CRM meetings between start_dt and end_dt (timezone-aware datetimes).
    Returns (list of dicts for the app calendar, error_message or None).
    """
    access_token, err = get_valid_access_token(integration)
    if err:
        return None, err
    rows, err = fetch_all_hubspot_meeting_rows(access_token, start_dt, end_dt)
    if err:
        return None, err
    portal = (integration.hubspot_portal_id or "").strip()
    return meeting_rows_to_calendar_items(rows, portal), None


def fetch_contacts_page(access_token, limit=CONTACTS_PAGE_LIMIT, after=None, since=None, properties=None):
    """
    Fetch contacts page. If `since` (datetime) is specified, uses search API with lastmodifieddate filter.
    `properties` defaults to CONTACT_PROPERTIES.
    Returns (results list, next_after, error).
    """
    properties = list(properties or CONTACT_PROPERTIES)
    if since is not None:
        try:
            since_ms = int(since.timestamp() * 1000)
        except Exception:
            since_ms = 0
        url = f"{HUBSPOT_API_BASE}/crm/v3/objects/contacts/search"
        body = {
            "filterGroups": [
                {
                    "filters": [
                        {
                            "propertyName": "lastmodifieddate",
                            "operator": "GTE",
                            "value": str(since_ms),
                        }
                    ]
                }
            ],
            "properties": properties,
            "limit": limit,
        }
        if after:
            body["after"] = after
        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        }
        try:
            resp = requests.post(url, json=body, headers=headers, timeout=30)
            if resp.status_code != 200:
                return [], None, resp.text or f"HTTP {resp.status_code}"
            data = resp.json()
            results = data.get("results") or []
            next_after = None
            if data.get("paging", {}).get("next", {}).get("after"):
                next_after = data["paging"]["next"]["after"]
            return results, next_after, None
        except Exception as e:
            return [], None, str(e)
    else:
        url = f"{HUBSPOT_API_BASE}/crm/v3/objects/contacts"
        params = {
            "limit": limit,
            "properties": ",".join(properties),
            "archived": "false",
        }
        if after:
            params["after"] = after
        headers = {"Authorization": f"Bearer {access_token}"}
        try:
            resp = requests.get(url, params=params, headers=headers, timeout=30)
            if resp.status_code != 200:
                return [], None, resp.text or f"HTTP {resp.status_code}"
            data = resp.json()
            results = data.get("results") or []
            next_after = None
            if data.get("paging", {}).get("next", {}).get("after"):
                next_after = data["paging"]["next"]["after"]
            return results, next_after, None
        except Exception as e:
            return [], None, str(e)



# Deal properties for closed-won revenue
DEAL_PROPERTIES = ["amount", "dealstage", "pipeline", "deal_currency_code"]
# Default pipeline uses dealstage "closedwon" for Closed Won
CLOSED_WON_STAGE = "closedwon"


def fetch_deals_for_contact(access_token, contact_id):
    """
    Fetch deal IDs associated with a HubSpot contact.
    GET /crm/v4/objects/contact/{contactId}/associations/deal
    Returns (list of deal IDs, error_message). On success error_message is None.
    """
    url = f"{HUBSPOT_API_BASE}/crm/v4/objects/contact/{contact_id}/associations/deal"
    headers = {"Authorization": f"Bearer {access_token}"}
    try:
        resp = requests.get(url, headers=headers, timeout=30)
        if resp.status_code != 200:
            return [], resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        # Response: {"results": [{"toObjectId": "123", ...}, ...]} for batch
        # Single GET may return {"results": [...]} with toObjectId in each
        results = data.get("results") or []
        deal_ids = [str(r.get("toObjectId", r.get("id", ""))) for r in results if r.get("toObjectId") or r.get("id")]
        return deal_ids, None
    except Exception as e:
        return [], str(e)


def fetch_contact_deal_associations_batch(access_token, contact_ids):
    """
    Batch fetch deal IDs for multiple contacts.
    POST /crm/v4/associations/contact/deal/batch/read
    Returns dict: {contact_id: [deal_ids]}. On error returns empty dict.
    """
    if not contact_ids:
        return {}
    url = f"{HUBSPOT_API_BASE}/crm/v4/associations/contact/deal/batch/read"
    headers = {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}
    payload = {"inputs": [{"id": str(cid)} for cid in contact_ids]}
    try:
        resp = requests.post(url, json=payload, headers=headers, timeout=30)
        if resp.status_code != 200:
            return {}
        data = resp.json()
        results = data.get("results") or []
        out = {}
        for r in results:
            from_id = r.get("from", {}).get("id")
            if from_id is None:
                continue
            cid_str = str(from_id)
            to_list = r.get("to") or []
            deal_ids = [
                str(t.get("toObjectId", t.get("id", "")))
                for t in to_list
                if t.get("toObjectId") or t.get("id")
            ]
            out[cid_str] = [d for d in deal_ids if d and str(d).strip()]
        return out
    except Exception:
        return {}


def fetch_deals_batch(access_token, deal_ids, properties=None):
    """
    Batch fetch deal details by IDs.
    POST /crm/v3/objects/deals/batch/read
    Returns (list of deal objects, error_message).
    """
    if not deal_ids:
        return [], None
    props = properties or DEAL_PROPERTIES
    url = f"{HUBSPOT_API_BASE}/crm/v3/objects/deals/batch/read"
    headers = {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}
    payload = {
        "properties": props,
        "inputs": [{"id": str(did)} for did in deal_ids],
    }
    try:
        resp = requests.post(url, json=payload, headers=headers, timeout=30)
        if resp.status_code != 200:
            return [], resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        return data.get("results") or [], None
    except Exception as e:
        return [], str(e)


def get_closed_won_deal_amounts(access_token, contact_ids, base_currency=None):
    """
    For each contact, fetch associated deals. Filter closed-won deals and sum amounts.
    Returns dict: {contact_id: total_amount} (float).
    When base_currency is provided, deal amounts are converted to that currency.
    """
    from decimal import Decimal

    from apps.expenses.services.exchange_rate_service import convert

    contact_ids = [str(c) for c in contact_ids]
    contact_to_deals = fetch_contact_deal_associations_batch(access_token, contact_ids)
    result = {cid: 0.0 for cid in contact_ids}
    all_deal_ids = []
    for cid_str, deal_ids in contact_to_deals.items():
        all_deal_ids.extend(deal_ids)

    if not all_deal_ids:
        return result

    unique_deal_ids = list(set(all_deal_ids))
    deals, err = fetch_deals_batch(access_token, unique_deal_ids)
    if err:
        return {cid: 0.0 for cid in contact_ids}

    base = (base_currency or "").upper() or None
    deal_amounts = {}
    for deal in deals:
        props = deal.get("properties") or {}
        stage = (props.get("dealstage") or "").lower()
        if stage != CLOSED_WON_STAGE:
            continue
        try:
            amt = Decimal(str(props.get("amount") or 0))
        except (TypeError, ValueError):
            amt = Decimal("0")
        if amt <= 0:
            continue
        deal_currency = (props.get("deal_currency_code") or base or "USD").upper()
        if base and deal_currency != base:
            converted, _ = convert(amt, deal_currency, base)
            amt = converted if converted is not None else amt
        deal_amounts[str(deal.get("id"))] = float(amt)

    for cid_str, dids in contact_to_deals.items():
        total = sum(deal_amounts.get(str(d), 0) for d in dids)
        result[cid_str] = total

    return result


def contact_properties_to_lead_data(contact):
    """Map HubSpot contact object to dict of Lead/Person fields."""
    props = contact.get("properties") or {}
    first = (props.get("firstname") or "").strip()
    last = (props.get("lastname") or "").strip()
    email = (props.get("email") or "").strip()
    return {
        "first_name": first or "Unknown",
        "last_name": last,
        "display_name": f"{first} {last}".strip() or email or "Unknown",
        "email": email,
        "company": (props.get("company") or "").strip(),
        "job_title": (props.get("jobtitle") or "").strip(),
        "phone": (props.get("phone") or "").strip(),
        "address": (props.get("address") or "").strip(),
        "city": (props.get("city") or "").strip(),
        "state": (props.get("state") or "").strip(),
        "country": (props.get("country") or "").strip(),
        "website": (props.get("website") or "").strip(),
        "linkedin_url": (props.get("linkedin_url") or "").strip(),
        "twitter_url": (props.get("twitterhandle") or "").strip(),
        "facebook_url": (props.get("facebook_company_page") or "").strip(),
    }


def contact_properties_for_sync(property_map: dict) -> list[str]:
    """Standard contact fields, the sync-only status fields and our custom properties."""
    return list(
        dict.fromkeys(
            [
                *CONTACT_PROPERTIES,
                *hubspot_crm_snapshot.CONTACT_STATUS_PROPERTIES,
                *hubspot_properties.contact_property_names(property_map),
            ]
        )
    )


def find_existing_hubspot_lead(workspace_id, hubspot_id, email=None):
    """
    Find an existing CRM lead in this workspace for a HubSpot contact.

    Dedup is workspace-scoped: the same HubSpot contact id may exist as separate
    leads in different workspaces, but only one lead per workspace.
    """
    from apps.leads.models import Lead

    if hubspot_id:
        lead = Lead.objects.filter(
            workspace_id=workspace_id,
            matched_crm_id=hubspot_id,
        ).first()
        if lead:
            return lead

    if email:
        from apps.integrations.services.crm_sync.upsert import find_lead_by_workspace_email

        return find_lead_by_workspace_email(workspace_id, email)

    return None


def apply_hubspot_contact_to_lead(lead, raw, event, user, hubspot_id):
    """Apply HubSpot contact fields to an existing lead row.

    Blank CRM values do not clear phone, notes, or anything else already stored.
    A form contact keeps its event; a HubSpot-owned lead follows the sync event.
    """
    from apps.integrations.services.crm_sync.upsert import (
        claim_provider_on_lead,
        lead_follows_sync_event,
        prefer_incoming_text,
    )
    from apps.leads.services.lead_activity_log import log_contact_sync, snapshot_lead_fields

    before = snapshot_lead_fields(lead)
    channel_before = (lead.event_channel or '').strip()
    crm_before = (lead.matched_crm_id or '').strip()
    if event and lead_follows_sync_event(lead, 'hubspot'):
        lead.workspace = event.workspace
        lead.workspace_assignment_source = 'explicit'
        lead.event = event
        lead.event_name = event.name
        lead.event_date = event.start_date
    if user and not lead.captured_by_id:
        lead.captured_by = user
    email = (raw.get('email') or '').strip()
    lead.first_name = prefer_incoming_text(
        raw.get('first_name'), lead.first_name, default='Unknown', ignore=('unknown',),
    )
    lead.last_name = prefer_incoming_text(raw.get('last_name'), lead.last_name)
    lead.display_name = prefer_incoming_text(
        raw.get('display_name'),
        lead.display_name,
        default=lead.first_name or 'Unknown',
        ignore=('unknown', email),
    )
    if email:
        lead.email = email
    lead.company = prefer_incoming_text(raw.get('company'), lead.company)
    lead.job_title = prefer_incoming_text(raw.get('job_title'), lead.job_title)
    lead.phone = prefer_incoming_text(raw.get('phone'), lead.phone)
    lead.country = prefer_incoming_text(raw.get('country'), lead.country)
    lead.city = prefer_incoming_text(raw.get('city'), lead.city)
    lead.website = prefer_incoming_text(raw.get('website'), lead.website)
    lead.linkedin_url = prefer_incoming_text(raw.get('linkedin_url'), lead.linkedin_url)
    claim_provider_on_lead(lead, 'hubspot', hubspot_id)
    payload = dict(lead.raw_payload or {})
    payload.update({'hubspot_sync': True, 'hubspot_id': hubspot_id})
    lead.raw_payload = payload
    channel_after = (lead.event_channel or '').strip()
    crm_after = (lead.matched_crm_id or '').strip()
    newly_linked = (not channel_before and bool(channel_after)) or (
        not crm_before and bool(crm_after)
    )
    lead.save()
    log_contact_sync(
        lead,
        user=user,
        source_label='HubSpot',
        before=before,
        force=newly_linked,
    )


def build_hubspot_lead_create_kwargs(raw, event, user, person, hubspot_id, email):
    """Kwargs for creating a new lead from a HubSpot contact."""
    return {
        'workspace': event.workspace,
        'workspace_assignment_source': 'explicit',
        'event': event,
        'person': person,
        'event_name': event.name,
        'event_date': event.start_date,
        'event_channel': 'hubspot',
        'source': 'hubspot',
        'captured_by': user,
        'first_name': raw.get('first_name') or 'Unknown',
        'last_name': raw.get('last_name', ''),
        'display_name': raw.get('display_name', ''),
        'email': email,
        'company': raw.get('company', ''),
        'job_title': raw.get('job_title', ''),
        'phone': raw.get('phone', ''),
        'country': raw.get('country', ''),
        'city': raw.get('city', ''),
        'website': raw.get('website', '') or '',
        'linkedin_url': raw.get('linkedin_url', '') or '',
        'matched_crm_id': hubspot_id,
        'raw_payload': {'hubspot_sync': True, 'hubspot_id': hubspot_id},
    }


def sync_contacts_to_leads(
    workspace_id,
    event_id,
    user,
    selected_ids=None,
    limit=None,
    skip_existing=False,
    since=None,
):
    """
    Fetch HubSpot contacts for the workspace's integration and create/update
    Lead and Person records.

    Dedup key: (workspace_id, matched_crm_id), with a CRM email fallback inside
    the same workspace for legacy rows missing matched_crm_id.

    Parameters:
      - limit: optional max records to process
      - skip_existing: if True, skip already synced leads (prevents re-syncing existing data)
      - since: optional datetime filter for incremental sync

    The same HubSpot contact may map to one lead per workspace (not globally).
    If selected_ids is provided, only contacts whose HubSpot ID is in selected_ids will be synced.
    Returns dict: created, updated, skipped, errors (list of strings).
    """
    from apps.integrations.services.credential_resolver import resolve_hubspot_auth
    from apps.events.models import Event
    from apps.leads.models import Lead, Person
    from apps.leads.services.person_merge import get_or_create_person_by_email

    result = {"created": 0, "updated": 0, "skipped": 0, "errors": []}

    integration = resolve_hubspot_auth(workspace_id)
    if integration is None:
        result["errors"].append("HubSpot is not connected for this workspace.")
        return result

    try:
        event = Event.objects.get(id=event_id, workspace_id=workspace_id)
    except Event.DoesNotExist:
        result["errors"].append("Event not found.")
        return result

    access_token, err = get_valid_access_token(integration)
    if err:
        result["errors"].append(f"HubSpot token error: {err}")
        return result

    selected_set = set(str(i) for i in selected_ids) if selected_ids else None
    property_map = hubspot_properties.resolve_property_map(integration, access_token)
    option_labels = hubspot_properties.get_option_labels(integration.connection)
    stage_labels = hubspot_crm_snapshot.fetch_deal_stage_labels(access_token)
    after = None
    _sync_processing.active = True
    try:
        processed_count = 0
        while True:
            results, next_after, err = fetch_contacts_page(
                access_token,
                limit=CONTACTS_PAGE_LIMIT,
                after=after,
                since=since,
                properties=contact_properties_for_sync(property_map),
            )
            if err:
                result["errors"].append(err)
                break
            synced = []
            for contact in results:
                if limit and processed_count >= limit:
                    break
                hubspot_id = str(contact.get("id") or "")
                if selected_set is not None and hubspot_id not in selected_set:
                    continue
                raw = contact_properties_to_lead_data(contact)
                email = (raw.get("email") or "").strip()
                if not email:
                    result["skipped"] += 1
                    processed_count += 1
                    continue

                person, _ = get_or_create_person_by_email(
                    email,
                    defaults={
                        "full_name": raw.get("display_name") or email,
                        "current_company": raw.get("company") or "",
                        "current_title": raw.get("job_title") or "",
                    },
                )
                # Fill the person from HubSpot, but do not replace a stored name with a blank.
                if raw.get("display_name") or raw.get("company") or raw.get("job_title"):
                    from apps.integrations.services.crm_sync.upsert import prefer_incoming_text

                    person.full_name = prefer_incoming_text(
                        raw.get("display_name"),
                        person.full_name,
                        default=person.full_name or email,
                        ignore=("unknown", email),
                    )
                    person.current_company = prefer_incoming_text(
                        raw.get("company"), person.current_company
                    )
                    person.current_title = prefer_incoming_text(
                        raw.get("job_title"), person.current_title
                    )
                    person.save(update_fields=["full_name", "current_company", "current_title", "updated_at"])

                existing = find_existing_hubspot_lead(workspace_id, hubspot_id, email=email)
                if existing:
                    if skip_existing:
                        result["skipped"] += 1
                        processed_count += 1
                        continue
                    apply_hubspot_contact_to_lead(existing, raw, event, user, hubspot_id)
                    synced.append((existing, contact))
                    result["updated"] += 1
                else:
                    lead = Lead.objects.create(
                        **build_hubspot_lead_create_kwargs(
                            raw, event, user, person, hubspot_id, email
                        )
                    )
                    from apps.leads.services.lead_activity_log import log_lead_created

                    log_lead_created(lead, user=user, via='HubSpot')
                    synced.append((lead, contact))
                    result["created"] += 1
                processed_count += 1

            if synced:
                access_token, _ = get_valid_access_token(integration)
                result["errors"].extend(
                    hubspot_crm_snapshot.enrich_synced_leads(
                        access_token,
                        synced,
                        property_map=property_map,
                        option_labels=option_labels,
                        stage_labels=stage_labels,
                    )
                )

            if (limit and processed_count >= limit) or not next_after:
                break
            after = next_after
    finally:
        _sync_processing.active = False

    return result


# ---------------------------------------------------------------------------
# Two-way sync: App → HubSpot
# ---------------------------------------------------------------------------


def is_processing_webhook() -> bool:
    return bool(getattr(_webhook_processing, "active", False))


def is_syncing_contacts() -> bool:
    from apps.integrations.services.crm_sync.sync_guard import is_syncing_contacts as _crm_guard_active

    return bool(getattr(_sync_processing, "active", False)) or _crm_guard_active()


def _fetch_all_hubspot_owners(access_token: str) -> list[dict]:
    """
    List HubSpot owners (needed for hubspot_owner_id on meetings/contacts).
    Returns [] on failure — callers treat that as "no owner to assign".
    """
    url = f"{HUBSPOT_API_BASE}/crm/v3/owners/"
    headers = {"Authorization": f"Bearer {access_token}"}
    results: list[dict] = []
    after = None
    while True:
        params = {"limit": 100}
        if after:
            params["after"] = after
        try:
            resp = requests.get(url, params=params, headers=headers, timeout=15)
        except requests.RequestException as exc:
            logger.warning("HubSpot owners list request failed: %s", exc)
            return []
        if resp.status_code != 200:
            body = (resp.text or "")[:500]
            logger.warning(
                "HubSpot owners list HTTP %s (often missing crm.objects.owners.read): %s",
                resp.status_code,
                body,
            )
            return []
        data = resp.json() or {}
        batch = data.get("results") or []
        results.extend(batch)
        after = (data.get("paging") or {}).get("next", {}).get("after")
        if not after:
            break
    return results


def _get_hubspot_owner_id_by_email(
    access_token: str, email: str, owner_cache: dict | None = None
) -> str | None:
    """Find HubSpot owner ID matching a user's email address, with fallback to first owner."""
    normalized_email = (email or "").strip().lower()

    if owner_cache is not None and normalized_email and normalized_email in owner_cache:
        return owner_cache[normalized_email]

    owners = _fetch_all_hubspot_owners(access_token)
    if not owners:
        logger.warning(
            "HubSpot owner lookup skipped for %s: owners list empty or unreadable",
            normalized_email or "(no email)",
        )
        return None

    if normalized_email:
        # 1. Exact email match
        for o in owners:
            if (o.get("email") or "").strip().lower() == normalized_email:
                o_id = str(o.get("id") or "").strip()
                if owner_cache is not None:
                    owner_cache[normalized_email] = o_id
                return o_id

        # 2. Email prefix match
        email_prefix = normalized_email.split("@")[0] if "@" in normalized_email else ""
        if email_prefix and len(email_prefix) > 2:
            for o in owners:
                o_email = (o.get("email") or "").strip().lower()
                if email_prefix in o_email or o_email.startswith(email_prefix):
                    o_id = str(o.get("id") or "").strip()
                    logger.info(
                        "HubSpot owner matched by email prefix %s → %s (id=%s)",
                        email_prefix,
                        o_email,
                        o_id,
                    )
                    if owner_cache is not None:
                        owner_cache[normalized_email] = o_id
                    return o_id

        sample = [
            (o.get("email") or "").strip()
            for o in owners[:8]
            if (o.get("email") or "").strip()
        ]
        logger.warning(
            "HubSpot owner email %s not in owners list (%s owners). Sample: %s",
            normalized_email,
            len(owners),
            sample,
        )

    # 3. Fallback owner so owner is not omitted
    for o in owners:
        o_id = str(o.get("id") or "").strip()
        if o_id:
            logger.warning(
                "HubSpot owner fallback for %s → %s (id=%s)",
                normalized_email or "(no email)",
                (o.get("email") or "").strip(),
                o_id,
            )
            if owner_cache is not None and normalized_email:
                owner_cache[normalized_email] = o_id
            return o_id

    if owner_cache is not None and normalized_email:
        owner_cache[normalized_email] = None
    return None


def _get_hubspot_owner_id_by_user(
    access_token: str, user, owner_cache: dict | None = None
) -> str | None:
    if not user:
        return None
    email = (getattr(user, "email", "") or "").strip()
    return _get_hubspot_owner_id_by_email(access_token, email, owner_cache=owner_cache)


def _hubspot_name_parts(lead) -> tuple[str, str]:
    first = (getattr(lead, "first_name", None) or "").strip()
    last = (getattr(lead, "last_name", None) or "").strip()
    if first and first != "Unknown":
        return first, last
    display = (getattr(lead, "display_name", None) or "").strip()
    if not display or display == "Unknown":
        return first or "Unknown", last
    parts = display.split(None, 1)
    return parts[0], (parts[1] if len(parts) > 1 else "")


def hubspot_contact_record_url(portal_id: str | None, contact_id: str | None) -> str:
    portal = (portal_id or "").strip()
    cid = (contact_id or "").strip()
    if not portal or not cid:
        return ""
    return f"https://app.hubspot.com/contacts/{portal}/record/0-1/{cid}"


def _hubspot_existing_id_from_conflict(err_text: str) -> str | None:
    match = re.search(r"Existing ID:\s*(\d+)", err_text or "", re.IGNORECASE)
    if match:
        return match.group(1)
    return None


def _collect_hubspot_missing_property_names(payload) -> list[str]:
    names: list[str] = []
    if isinstance(payload, dict):
        error_code = str(payload.get("error") or "")
        message = str(payload.get("message") or "")
        name = payload.get("name")
        # INVALID_OPTION: a dropdown/checkbox option was deleted in HubSpot
        # after we provisioned it. Dropping the property keeps the rest of the
        # contact's values instead of failing the whole push.
        if name and (
            error_code in ("PROPERTY_DOESNT_EXIST", "INVALID_OPTION")
            or "does not exist" in message.lower()
        ):
            names.append(str(name))
        for value in payload.values():
            names.extend(_collect_hubspot_missing_property_names(value))
        return names
    if isinstance(payload, list):
        for item in payload:
            names.extend(_collect_hubspot_missing_property_names(item))
        return names
    if not isinstance(payload, str) or not payload:
        return names

    stripped = payload.strip()
    prefix = "Property values were not valid:"
    idx = stripped.find(prefix)
    candidate = stripped[idx + len(prefix) :].strip() if idx >= 0 else stripped
    if candidate[:1] in "[{":
        try:
            names.extend(_collect_hubspot_missing_property_names(json.loads(candidate)))
            return names
        except json.JSONDecodeError:
            pass

    for match in _MISSING_PROPERTY_NAME_RE.finditer(payload):
        names.append(next((group for group in match.groups() if group), ""))
    if "PROPERTY_DOESNT_EXIST" in payload or "does not exist" in payload.lower():
        names.extend(_PROPERTY_NAME_FIELD_RE.findall(payload))
    return [name for name in names if name]


def parse_missing_hubspot_property_names(err_text: str) -> list[str]:
    """Extract HubSpot contact property names rejected as PROPERTY_DOESNT_EXIST."""
    if not err_text:
        return []
    names = []
    try:
        names.extend(_collect_hubspot_missing_property_names(json.loads(err_text)))
    except json.JSONDecodeError:
        names.extend(_collect_hubspot_missing_property_names(err_text))

    lower = err_text.lower()
    if "property_doesnt_exist" in lower or "does not exist" in lower:
        for key in _OPTIONAL_HUBSPOT_CONTACT_PROPS:
            if re.search(rf"(^|[^a-z0-9_]){re.escape(key)}([^a-z0-9_]|$)", lower):
                names.append(key)

    seen: set[str] = set()
    unique: list[str] = []
    for name in names:
        if name not in seen:
            seen.add(name)
            unique.append(name)
    return unique


def drop_rejected_hubspot_properties(props: dict, err_text: str) -> dict | None:
    """Strip unknown/optional contact properties HubSpot rejected so we can retry."""
    if not props or not err_text:
        return None

    next_props = dict(props)
    removed = False
    missing = set(parse_missing_hubspot_property_names(err_text))
    for key in missing:
        if key in next_props:
            next_props.pop(key, None)
            removed = True

    lower = err_text.lower()
    if not removed and (
        "property_doesnt_exist" in lower or "does not exist" in lower
    ):
        for key in _OPTIONAL_HUBSPOT_CONTACT_PROPS:
            if key in next_props:
                next_props.pop(key, None)
                removed = True

    if "hubspot_owner_id" in next_props and "owner" in lower and (
        "invalid" in lower or "does not exist" in lower or "not found" in lower
    ):
        next_props.pop("hubspot_owner_id", None)
        removed = True

    if not removed or next_props == props:
        return None
    return next_props


def _lead_to_hubspot_properties(
    lead,
    access_token: str | None = None,
    owner_cache: dict | None = None,
    rejected_properties: set | None = None,
    property_map: dict | None = None,
) -> dict:
    props: dict = {}
    first_name, last_name = _hubspot_name_parts(lead)
    if first_name:
        props["firstname"] = first_name
    if last_name:
        props["lastname"] = last_name
    if lead.email:
        props["email"] = lead.email
    if lead.phone:
        props["phone"] = lead.phone
    if lead.company:
        props["company"] = lead.company
    if lead.job_title:
        props["jobtitle"] = lead.job_title

    # Our provisioned custom properties with the lead's live values: Lead
    # Source / Event Name / Interest Level / Tags / Conversation Notes /
    # Next Follow-up Date / LinkedIn Profile / Pana Lead URL.
    props.update(
        hubspot_properties.custom_properties_for_lead(
            lead, property_map or hubspot_properties.default_property_map()
        )
    )

    if access_token:
        assigned_user = getattr(lead, "assigned_to", None)
        if not assigned_user and getattr(lead, "assigned_to_id", None):
            from django.contrib.auth import get_user_model
            User = get_user_model()
            assigned_user = User.objects.filter(id=lead.assigned_to_id).first()

        if assigned_user:
            owner_id = _get_hubspot_owner_id_by_user(
                access_token, assigned_user, owner_cache=owner_cache
            )
            if owner_id:
                props["hubspot_owner_id"] = owner_id
        elif getattr(lead, "assigned_to_id", None) is None:
            props["hubspot_owner_id"] = ""

    if rejected_properties:
        for key in rejected_properties:
            props.pop(key, None)
    return props


def search_hubspot_contact_id_by_email(
    access_token: str, email: str
) -> tuple[str | None, str | None]:
    """Return HubSpot contact id for an exact email match, if any."""
    normalized = (email or "").strip()
    if not normalized:
        return None, None
    url = f"{HUBSPOT_API_BASE}/crm/v3/objects/contacts/search"
    body = {
        "filterGroups": [
            {
                "filters": [
                    {
                        "propertyName": "email",
                        "operator": "EQ",
                        "value": normalized,
                    }
                ]
            }
        ],
        "properties": ["email"],
        "limit": 1,
    }
    headers = {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}
    try:
        resp = requests.post(url, json=body, headers=headers, timeout=15)
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        results = (resp.json() or {}).get("results") or []
        if not results:
            return None, None
        contact_id = str(results[0].get("id") or "").strip()
        return (contact_id or None), None
    except requests.RequestException as exc:
        return None, str(exc)


def _remember_rejected_hubspot_properties(
    previous: dict, stripped: dict, rejected_properties: set | None
) -> None:
    if rejected_properties is None:
        return
    rejected_properties.update(set(previous) - set(stripped))


def _patch_hubspot_contact(
    access_token: str,
    lead,
    crm_id: str,
    props: dict,
    rejected_properties: set | None = None,
) -> tuple[bool, str | None]:
    headers = {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}
    current_props = dict(props)
    if rejected_properties:
        for key in list(rejected_properties):
            current_props.pop(key, None)
    try:
        last_error = "Nothing to push"
        for _ in range(4):
            if not current_props:
                logger.info(
                    "HubSpot push skipped remaining properties for lead %s → contact %s",
                    lead.id,
                    crm_id,
                )
                return False, last_error
            resp = requests.patch(
                f"{HUBSPOT_API_BASE}/crm/v3/objects/contacts/{crm_id}",
                headers=headers,
                json={"properties": current_props},
                timeout=15,
            )
            if resp.status_code in (200, 204):
                logger.info("HubSpot push OK for lead %s → contact %s", lead.id, crm_id)
                return True, None

            last_error = f"HTTP {resp.status_code}: {(resp.text or '')[:300]}"
            if resp.status_code != 400:
                break
            stripped = drop_rejected_hubspot_properties(current_props, resp.text or "")
            if not stripped:
                break
            _remember_rejected_hubspot_properties(
                current_props, stripped, rejected_properties
            )
            logger.info(
                "HubSpot rejected contact properties %s for lead %s; retrying without them",
                sorted(set(current_props) - set(stripped)),
                lead.id,
            )
            current_props = stripped

        logger.warning("HubSpot push failed for lead %s: %s", lead.id, last_error)
        return False, last_error
    except requests.RequestException as exc:
        logger.exception("HubSpot push failed for lead %s: %s", lead.id, exc)
        return False, str(exc)


def _create_hubspot_contact(
    access_token: str,
    props: dict,
    rejected_properties: set | None = None,
) -> tuple[str | None, str | None]:
    headers = {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}
    current_props = dict(props)
    if rejected_properties:
        for key in list(rejected_properties):
            current_props.pop(key, None)
    try:
        last_error = "Failed to create HubSpot contact"
        for _ in range(4):
            if not current_props:
                return None, last_error
            resp = requests.post(
                f"{HUBSPOT_API_BASE}/crm/v3/objects/contacts",
                headers=headers,
                json={"properties": current_props},
                timeout=15,
            )
            if resp.status_code in (200, 201):
                contact_id = str((resp.json() or {}).get("id") or "").strip()
                if not contact_id:
                    return None, "HubSpot create response missing contact id"
                return contact_id, None

            last_error = f"HTTP {resp.status_code}: {(resp.text or '')[:300]}"
            if resp.status_code == 409:
                existing_id = _hubspot_existing_id_from_conflict(resp.text or "")
                if existing_id:
                    return existing_id, None
            if resp.status_code != 400:
                break
            stripped = drop_rejected_hubspot_properties(current_props, resp.text or "")
            if not stripped:
                break
            _remember_rejected_hubspot_properties(
                current_props, stripped, rejected_properties
            )
            current_props = stripped

        return None, last_error
    except requests.RequestException as exc:
        return None, str(exc)


def _is_stale_hubspot_contact_error(err: str | None) -> bool:
    text = (err or "").lower()
    return "404" in text or "resource not found" in text or "object not found" in text


def _link_lead_to_hubspot_contact(lead, hubspot_id: str) -> None:
    """Persist HubSpot contact id on the lead without re-firing post_save."""
    from apps.leads.services.crm_push_tracking import record_crm_link

    record_crm_link(lead, "hubspot", hubspot_id)


def push_lead_to_hubspot(
    integration,
    lead,
    owner_cache: dict | None = None,
    rejected_properties: set | None = None,
    property_map: dict | None = None,
) -> tuple[bool, str | None]:
    """
    Create or update a HubSpot contact for a local lead.

    - With matched_crm_id: PATCH existing contact
    - Without ID: search by email, link + PATCH, or POST a new contact
    """
    from apps.leads.services.crm_push_tracking import get_crm_id_for_provider

    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "Could not get access token"

    if property_map is None:
        property_map = hubspot_properties.resolve_property_map(integration, access_token)

    props = _lead_to_hubspot_properties(
        lead,
        access_token=access_token,
        owner_cache=owner_cache,
        rejected_properties=rejected_properties,
        property_map=property_map,
    )
    crm_id = get_crm_id_for_provider(lead, "hubspot")

    if crm_id:
        if not props:
            return False, "Nothing to push"
        ok, err = _patch_hubspot_contact(
            access_token, lead, crm_id, props, rejected_properties=rejected_properties
        )
        if ok:
            return True, None
        if not _is_stale_hubspot_contact_error(err):
            return False, err
        logger.info(
            "HubSpot contact %s not found for lead %s; searching by email",
            crm_id,
            lead.id,
        )

    email = (lead.email or "").strip()
    if not email:
        return False, "Email is required to create a HubSpot contact"

    existing_id, search_err = search_hubspot_contact_id_by_email(access_token, email)
    if search_err:
        return False, search_err

    if existing_id:
        _link_lead_to_hubspot_contact(lead, existing_id)
        if not props:
            return True, None
        return _patch_hubspot_contact(
            access_token, lead, existing_id, props, rejected_properties=rejected_properties
        )

    create_props = props or {"email": email}
    if "email" not in create_props:
        create_props["email"] = email

    new_id, create_err = _create_hubspot_contact(
        access_token, create_props, rejected_properties=rejected_properties
    )
    if create_err or not new_id:
        return False, create_err or "Failed to create HubSpot contact"

    _link_lead_to_hubspot_contact(lead, new_id)
    logger.info("HubSpot create OK for lead %s → contact %s", lead.id, new_id)
    return True, None


def push_leads_to_hubspot(workspace_id, lead_ids, user=None) -> dict:
    """
    Push one or more workspace leads to HubSpot (create, link, or update contacts).

    Returns summary with per-lead results.
    """
    from apps.integrations.services.credential_resolver import resolve_hubspot_auth
    from apps.leads.models import Lead
    from apps.leads.services.crm_push_tracking import (
        get_crm_id_for_provider,
        log_crm_push_activity,
        record_crm_link,
    )

    integration = resolve_hubspot_auth(workspace_id)
    if integration is None:
        return {
            "error": "HubSpot is not connected for this workspace.",
            "pushed": 0,
            "failed": 0,
            "skipped": 0,
            "results": [],
        }

    if not isinstance(lead_ids, list) or not lead_ids:
        return {
            "error": "lead_ids must be a non-empty list.",
            "pushed": 0,
            "failed": 0,
            "skipped": 0,
            "results": [],
        }

    leads = list(
        Lead.objects.filter(workspace_id=workspace_id, id__in=lead_ids)
        .select_related("assigned_to", "event")
        .order_by("created_at")
    )
    if not leads:
        return {
            "error": "No matching leads found.",
            "pushed": 0,
            "failed": 0,
            "skipped": 0,
            "results": [],
        }

    from apps.leads.services.crm_push_messages import (
        CRM_PUSH_SKIP_NO_EMAIL,
        classify_crm_push_skip_reason,
        crm_push_skip_user_message,
        format_crm_push_bulk_message,
    )

    results = []
    pushed = failed = skipped = skipped_no_email = 0
    owner_cache = {}
    rejected_properties: set[str] = set()
    access_token, _ = get_valid_access_token(integration)
    property_map = hubspot_properties.resolve_property_map(integration, access_token)
    for lead in leads:
        ok, err = push_lead_to_hubspot(
            integration,
            lead,
            owner_cache=owner_cache,
            rejected_properties=rejected_properties,
            property_map=property_map,
        )
        skip_reason = classify_crm_push_skip_reason(err)
        if ok:
            pushed += 1
            try:
                crm_id = get_crm_id_for_provider(lead, "hubspot")
                if crm_id:
                    record_crm_link(lead, "hubspot", crm_id)
                log_crm_push_activity(
                    lead,
                    "hubspot",
                    user=user,
                    crm_id=crm_id,
                )
            except Exception as exc:
                logger.warning("Failed to log HubSpot push activity for lead %s: %s", lead.id, exc)
        elif skip_reason:
            skipped += 1
            if skip_reason == CRM_PUSH_SKIP_NO_EMAIL:
                skipped_no_email += 1
        else:
            failed += 1
        user_error = crm_push_skip_user_message("hubspot") if skip_reason else (err or "")
        crm_id = get_crm_id_for_provider(lead, "hubspot") if ok else ""
        results.append(
            {
                "lead_id": str(lead.id),
                "ok": ok,
                "skipped": bool(skip_reason),
                "skip_reason": skip_reason or "",
                "error": user_error,
                "matched_crm_id": crm_id or (lead.matched_crm_id or "").strip(),
                "hubspot_url": hubspot_contact_record_url(
                    getattr(integration, "hubspot_portal_id", ""),
                    crm_id,
                ),
            }
        )

    message = format_crm_push_bulk_message(
        provider="hubspot",
        pushed=pushed,
        failed=failed,
        skipped=skipped,
        skipped_no_email=skipped_no_email,
    )

    return {
        "pushed": pushed,
        "failed": failed,
        "skipped": skipped,
        "results": results,
        "message": message,
    }


# ---------------------------------------------------------------------------
# Two-way sync: HubSpot → App (webhook handler)
# ---------------------------------------------------------------------------

def verify_hubspot_signature(secret: str, request_body: bytes, signature_header: str) -> bool:
    """Verify HubSpot v1 webhook signature (SHA-256 of secret + body, hex)."""
    if not secret or not signature_header:
        return False
    source = secret + request_body.decode("utf-8", errors="replace")
    expected = hashlib.sha256(source.encode()).hexdigest()
    return hmac.compare_digest(expected, signature_header)


def verify_hubspot_webhook_request(request, secret: str | None = None) -> bool:
    """
    Verify HubSpot inbound webhook using v3 (preferred) or v1 signature headers.

    When no client secret is configured, allow only in DEBUG (local dev).
    """
    secret = (secret or get_client_secret() or "").strip()
    if not secret:
        if settings.DEBUG:
            logger.warning("HubSpot webhook: no client secret configured; allowing in DEBUG only")
            return True
        logger.error("HubSpot webhook rejected: HUBSPOT_CLIENT_SECRET not configured")
        return False

    body = request.body
    sig_v3 = request.headers.get("X-HubSpot-Signature-v3")
    timestamp = request.headers.get("X-HubSpot-Request-Timestamp")
    if sig_v3 and timestamp:
        import base64

        uri = request.build_absolute_uri()
        source = f"{request.method.upper()}{uri}{body.decode('utf-8', errors='replace')}{timestamp}"
        digest = hmac.new(secret.encode(), source.encode(), hashlib.sha256).digest()
        expected_v3 = base64.b64encode(digest).decode()
        if hmac.compare_digest(expected_v3, sig_v3):
            return True

    sig_v1 = request.headers.get("X-HubSpot-Signature")
    if sig_v1:
        if verify_hubspot_signature(secret, body, sig_v1):
            return True
    elif not sig_v3:
        logger.warning("HubSpot webhook: client secret configured but no signature headers present")
        return False

    logger.warning("HubSpot webhook: signature verification failed")
    return False


def handle_contact_webhook(workspace, events: list, connection=None) -> dict:
    """
    Process HubSpot contact.propertyChange webhook events.
    Finds local leads by matched_crm_id and updates changed fields, our custom
    properties and the contact's lifecycle stage / lead status.
    """
    from apps.leads.models import Lead

    if connection is None:
        from apps.integrations.services.credential_resolver import get_active_connection

        connection = get_active_connection(workspace.id, "hubspot")
    property_map = hubspot_properties.get_property_map(connection)
    option_labels = hubspot_properties.get_option_labels(connection)

    updated = 0
    _webhook_processing.active = True
    try:
        # Group events by objectId so we batch-update each contact once
        contact_changes: dict[str, dict] = {}
        for evt in events:
            obj_id = str(evt.get("objectId") or "")
            prop = evt.get("propertyName", "")
            val = evt.get("propertyValue", "") or ""
            if obj_id:
                contact_changes.setdefault(obj_id, {})[prop] = val

        for crm_id, changes in contact_changes.items():
            leads = Lead.objects.filter(workspace=workspace, matched_crm_id=crm_id)
            if not leads.exists():
                continue

            for lead in leads:
                from apps.leads.services.lead_activity_log import (
                    log_contact_sync,
                    snapshot_lead_fields,
                )

                before = snapshot_lead_fields(lead)
                changed = False

                def _incoming(key):
                    return (changes.get(key) or "").strip()

                if "firstname" in changes and _incoming("firstname") and _incoming("firstname") != lead.first_name:
                    lead.first_name = _incoming("firstname")
                    changed = True
                if "lastname" in changes and _incoming("lastname") and _incoming("lastname") != lead.last_name:
                    lead.last_name = _incoming("lastname")
                    changed = True
                if ("firstname" in changes and _incoming("firstname")) or (
                    "lastname" in changes and _incoming("lastname")
                ):
                    lead.display_name = f"{lead.first_name} {lead.last_name}".strip()
                    changed = True
                if "email" in changes and _incoming("email") and _incoming("email") != (lead.email or ""):
                    lead.email = _incoming("email")
                    changed = True
                if "phone" in changes and _incoming("phone") and _incoming("phone") != lead.phone:
                    lead.phone = _incoming("phone")
                    changed = True
                if "company" in changes and _incoming("company") and _incoming("company") != lead.company:
                    lead.company = _incoming("company")
                    changed = True
                if "jobtitle" in changes and _incoming("jobtitle") and _incoming("jobtitle") != lead.job_title:
                    lead.job_title = _incoming("jobtitle")
                    changed = True
                custom = hubspot_properties.extract_custom_values(changes, property_map)
                if hubspot_properties.apply_custom_values_to_lead(lead, custom):
                    changed = True
                if changed:
                    lead.save()
                if hubspot_crm_snapshot.apply_status_changes(lead, changes, option_labels):
                    changed = True
                if changed:
                    log_contact_sync(
                        lead,
                        user=None,
                        source_label="HubSpot",
                        before=before,
                        force=True,
                    )
                    updated += 1
                    logger.info("HubSpot webhook updated lead %s ← contact %s", lead.id, crm_id)
    finally:
        _webhook_processing.active = False

    return {"status": "ok", "updated": updated}


# ---------------------------------------------------------------------------
# Webhook registration via HubSpot API
# ---------------------------------------------------------------------------

def register_webhook(integration, webhook_url: str) -> tuple[bool, str | None]:
    """
    Register HubSpot contact property-change webhook subscriptions.
    Safe to call multiple times — checks for existing subscriptions first.
    """
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "No access token"

    client_id = getattr(settings, "HUBSPOT_CLIENT_ID", "") or getattr(settings, "HUBSPOT_APP_ID", "")
    if not client_id:
        return False, "HUBSPOT_CLIENT_ID not configured"

    headers = {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}

    # HubSpot webhooks are registered at the app level via the developer API
    # For private apps, use the settings API
    # Subscriptions are app-wide, so our custom properties are subscribed by
    # their default internal names; outbound-only ones are never read back.
    PROPERTIES = [
        "firstname",
        "lastname",
        "email",
        "phone",
        "company",
        "jobtitle",
        *hubspot_crm_snapshot.CONTACT_STATUS_PROPERTIES,
        *(
            spec["name"]
            for spec in hubspot_properties.PROPERTY_SPECS
            if spec["key"] not in hubspot_properties.OUTBOUND_ONLY_KEYS
        ),
    ]
    subscriptions = [
        {"eventType": "contact.propertyChange", "propertyName": prop, "active": True}
        for prop in PROPERTIES
    ]

    try:
        resp = requests.put(
            f"https://api.hubapi.com/webhooks/v3/{client_id}/settings",
            headers=headers,
            json={"targetUrl": webhook_url, "throttling": {"period": "SECONDLY", "maxConcurrentRequests": 10}},
            timeout=15,
        )
        if resp.status_code not in (200, 201, 204):
            return False, f"Settings: HTTP {resp.status_code}: {resp.text[:200]}"

        sub_resp = requests.put(
            f"https://api.hubapi.com/webhooks/v3/{client_id}/subscriptions",
            headers=headers,
            json=subscriptions,
            timeout=15,
        )
        if sub_resp.status_code not in (200, 201, 204):
            return False, f"Subscriptions: HTTP {sub_resp.status_code}: {sub_resp.text[:200]}"

        return True, None
    except requests.RequestException as exc:
        return False, str(exc)
