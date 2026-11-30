"""Sync platform event-directory entries to Webflow CMS (Data API v2)."""

from __future__ import annotations

import logging
import re
from typing import Any

import requests
from django.conf import settings
from django.core.cache import cache

from apps.platform.models.event_directory import EventDirectorySheetIntegration
from apps.platform.services.csv_import import _truthy
from apps.platform.services.sheet_sync import WEBFLOW_EXPORT_COLUMNS

logger = logging.getLogger(__name__)

WEBFLOW_API = "https://api.webflow.com/v2"
FIELD_MAP_CACHE_KEY = "platform:webflow:field_map:{collection_id}"
FIELD_MAP_CACHE_TTL = 3600
PUBLISH_BATCH_SIZE = 100

_META_COLUMNS = frozenset(
    {
        "Item ID",
        "Collection ID",
        "Locale ID",
        "Archived",
        "Draft",
        "Created On",
        "Updated On",
        "Published On",
    }
)

_SHEET_COLUMN_SLUG_FALLBACK: dict[str, str] = {
    "Events": "name",
    "Slug": "slug",
    "Event Dates": "event-dates",
    "Meta Title": "meta-title",
    "Meta Description": "meta-description",
    "Short Description": "short-description",
    "Event Description": "event-description",
    "Event Format": "event-format",
    "Event Location": "event-location",
    "Audience Segment": "audience-segment",
    "Event Price Bracket": "event-price-bracket",
    "Event Industry": "event-industry",
    "Ticket URL": "ticket-url",
    "Organiser Name": "organiser-name",
    "Event Website": "event-website",
    "Logo": "logo",
    "Confirmed Attendees": "confirmed-attendees",
    "Projected Attendees": "projected-attendees",
    "Speaker Count": "speaker-count",
    "Speaker Detail": "speaker-detail",
    "Ticket Price / Entry": "ticket-price-entry",
    "Ticket Price Detail": "ticket-price-detail",
    "Exhibitor Count": "exhibitor-count",
    "Sponsor Price From": "sponsor-price-from",
    "Sponsor Price To": "sponsor-price-to",
    "Past Editions": "past-editions",
    "Avg Deal Closed": "avg-deal-closed",
    "Networking Hours": "networking-hours",
    "Registration Status": "registration-status",
    "Sponsorship Tiers": "sponsorship-tiers",
    "Exhibitors": "exhibitors",
    "Sponsorship Pack URL": "sponsorship-pack-url",
    # Typo field on some sites (missing 's'); prefer correct slug when both exist.
    "Sponorship Pack URL": "sponorship-pack-url",
    "Card 1 Heading": "card-1-heading",
    "Card 1 Footer Note": "card-1-footer-note",
    "Card 2 Heading": "card-2-heading",
    "Card 2 Footer Note": "card-2-footer-note",
    "Card 3 Heading": "card-3-heading",
    "Card 3 Footer Note": "card-3-footer-note",
    "Average Rating": "average-rating",
    "Review Count": "review-count",
    "Card 1 Stats": "card-1-stats",
    "Card 2 Stats": "card-2-stats",
    "Card 3 Stats": "card-3-stats",
    "Who should attend": "who-should-attend",
    "Who should not attend": "who-should-not-attend",
}

# These CMS types need IDs / special payloads — skip unless we resolve References.
_SKIP_FIELD_TYPES = frozenset(
    {
        "Option",
        "File",
        "Video",
        "MembershipPlan",
        "User",
    }
)

# Related CMS collections on the Pana Marketing site (and similar setups).
# Events Reference fields point at these; we upsert unique values first, then link.
RELATED_COLLECTION_SPECS: tuple[dict[str, Any], ...] = (
    {
        "key": "locations",
        "webflow_names": ("Event Locations",),
        "sheet_column": "Event Location",
        "event_field_slugs": ("event-location",),
    },
    {
        "key": "industries",
        "webflow_names": ("Event Industries",),
        "sheet_column": "Event Industry",
        "event_field_slugs": ("event-industry",),
    },
    {
        "key": "formats",
        "webflow_names": ("Formats",),
        "sheet_column": "Event Format",
        "event_field_slugs": ("event-format",),
    },
    {
        "key": "audiences",
        "webflow_names": ("Audiences",),
        "sheet_column": "Audience Segment",
        "event_field_slugs": ("audience-segment",),
    },
    {
        "key": "prices",
        "webflow_names": ("Event prices", "Event Prices"),
        "sheet_column": "Event Price Bracket",
        "event_field_slugs": ("event-price-bracket",),
    },
)

EVENTS_COLLECTION_NAMES = frozenset({"events"})


def _norm_lookup_key(value: str) -> str:
    """Normalize labels/slugs so 'in-person', 'In Person', and 'in_person' match."""
    text = re.sub(r"[\s_\-]+", " ", (value or "").strip().lower())
    return text.strip()


def _is_unique_slug_conflict(exc: Exception) -> bool:
    msg = str(exc or "").lower()
    if "unique value is already in database" in msg:
        return True
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        for detail in body.get("details") or []:
            if not isinstance(detail, dict):
                continue
            desc = str(detail.get("description") or "").lower()
            if detail.get("param") == "slug" and "already" in desc:
                return True
    return False


def _humanize_lookup_label(value: str) -> str:
    """Prefer a readable CMS name while keeping slug-friendly source values."""
    text = (value or "").strip()
    if not text:
        return ""
    if " " in text or text != text.lower():
        return text
    return re.sub(r"[-_]+", " ", text).strip().title() or text


class WebflowAPIError(Exception):
    def __init__(self, message: str, *, status_code: int | None = None, body: Any = None):
        super().__init__(message)
        self.status_code = status_code
        self.body = body


def webflow_config(
    integration: EventDirectorySheetIntegration | None = None,
) -> tuple[str, str, str]:
    integration = integration or EventDirectorySheetIntegration.objects.order_by(
        "-updated_at"
    ).first()
    token = ""
    collection_id = getattr(settings, "WEBFLOW_EVENTS_COLLECTION_ID", "") or ""
    locale_id = getattr(settings, "WEBFLOW_DEFAULT_LOCALE_ID", "") or ""
    if integration:
        token = integration.get_webflow_token()
        if integration.webflow_collection_id:
            collection_id = integration.webflow_collection_id
        if integration.webflow_locale_id:
            locale_id = integration.webflow_locale_id
    if not token:
        token = (getattr(settings, "WEBFLOW_SITE_TOKEN", None) or "").strip()
    return token, collection_id, locale_id


def is_webflow_configured(integration: EventDirectorySheetIntegration | None = None) -> bool:
    token, collection_id, _ = webflow_config(integration)
    return bool(token and collection_id)


def _cms_locale_id_from_site(site: dict) -> str:
    """Extract cmsLocaleId from Webflow v2 site.locales (primary → secondary).

    Prefer cmsLocaleId only — page locale ``id`` is not valid for CMS item APIs
    and causes \"Locale not found\" on some collections.
    """
    locales = site.get("locales")
    if not isinstance(locales, dict):
        return ""

    primary = locales.get("primary")
    if isinstance(primary, dict):
        cms_id = (primary.get("cmsLocaleId") or "").strip()
        if cms_id:
            return cms_id

    for loc in locales.get("secondary") or []:
        if not isinstance(loc, dict):
            continue
        cms_id = (loc.get("cmsLocaleId") or "").strip()
        if cms_id:
            return cms_id
    return ""


def _is_locale_not_found_error(exc: Exception) -> bool:
    msg = str(exc or "").lower()
    return "locale not found" in msg


def ensure_webflow_locale_id(
    token: str,
    locale_id: str = "",
    *,
    site_id: str | None = None,
) -> str:
    """Resolve a valid CMS locale, preferring the site's primary cmsLocaleId.

    Saved page-locale IDs (or stale IDs from another site) cause \"Locale not found\"
    on related collections and must be replaced.
    """
    configured = (locale_id or "").strip()
    if not site_id:
        sites_data = _request("GET", "/sites", token=token)
        sites = sites_data.get("sites") or []
        if not sites or not isinstance(sites[0], dict):
            return configured
        site_id = (sites[0].get("id") or "").strip()
    if not site_id:
        return configured
    site = _request("GET", f"/sites/{site_id}", token=token)
    primary = _cms_locale_id_from_site(site)
    if not configured:
        return primary
    if not primary:
        return configured
    # Accept configured only when it matches a known CMS locale on this site.
    known: set[str] = {primary}
    locales = site.get("locales") if isinstance(site, dict) else None
    if isinstance(locales, dict):
        for loc in locales.get("secondary") or []:
            if isinstance(loc, dict):
                cms_id = (loc.get("cmsLocaleId") or "").strip()
                if cms_id:
                    known.add(cms_id)
    if configured in known:
        return configured
    logger.info(
        "Replacing invalid Webflow locale %s with site primary cmsLocaleId %s",
        configured,
        primary,
    )
    return primary


def apply_webflow_integration_settings(
    integration: EventDirectorySheetIntegration,
    data: dict,
    *,
    user=None,
    persist: bool = True,
    allow_clear: bool = False,
) -> EventDirectorySheetIntegration:
    """Apply Webflow token/collection/locale from API request (e.g. unsaved form fields).

    By default empty collection/locale values are ignored so sync/verify calls do not
    wipe saved settings when the client omits or sends blank form fields.
    """
    changed = False
    token = (data.get("webflow_site_token") or "").strip()
    if token:
        integration.set_webflow_token(token)
        changed = True
    if "webflow_collection_id" in data:
        collection_id = (data.get("webflow_collection_id") or "").strip()
        if collection_id or allow_clear:
            integration.webflow_collection_id = collection_id
            changed = True
    if "webflow_locale_id" in data:
        locale_id = (data.get("webflow_locale_id") or "").strip()
        if locale_id or allow_clear:
            integration.webflow_locale_id = locale_id
            changed = True
    if "webflow_related_collections" in data and isinstance(
        data.get("webflow_related_collections"), dict
    ):
        cleaned: dict[str, str] = {}
        for key, value in data["webflow_related_collections"].items():
            cid = (value or "").strip() if isinstance(value, str) else ""
            if cid:
                cleaned[str(key)] = cid
        if cleaned or allow_clear:
            integration.webflow_related_collections = cleaned
            changed = True
    if user is not None:
        integration.connected_by = user
        changed = True
    if changed and persist:
        integration.save()
    return integration


def resolve_events_collection_id(
    *,
    token: str,
    saved_collection_id: str,
    collections: list[dict[str, str]],
) -> tuple[str, str]:
    """
    Prefer the site's CMS collection named "Events".

    If the saved ID points at Event prices / Locations / etc., or is missing,
    switch to the detected Events collection.
    """
    detected_events_id, _ = detect_related_collections(collections)
    saved = (saved_collection_id or "").strip()

    if detected_events_id and saved == detected_events_id:
        return detected_events_id, "events"

    if saved:
        try:
            data = _request("GET", f"/collections/{saved}", token=token)
            name = (data.get("displayName") or data.get("slug") or "").strip()
            if name.lower() == "events":
                return saved, name
            # Saved ID is a different collection (e.g. Event prices) — use Events.
            if detected_events_id:
                logger.warning(
                    "Webflow collection %s is %r, not Events — using %s",
                    saved,
                    name,
                    detected_events_id,
                )
                return detected_events_id, "Events"
            return saved, name or "unknown"
        except WebflowAPIError as exc:
            if exc.status_code == 404 and detected_events_id:
                logger.warning(
                    "Saved Webflow collection %s not found — using Events %s",
                    saved,
                    detected_events_id,
                )
                return detected_events_id, "Events"
            raise

    if detected_events_id:
        return detected_events_id, "Events"
    return "", ""


def detect_related_collections(
    collections: list[dict[str, str]],
) -> tuple[str, dict[str, str]]:
    """
    Match site collections by display name.

    Returns (events_collection_id, related_map).
    """
    by_name: dict[str, str] = {}
    for col in collections:
        name = (col.get("name") or "").strip().lower()
        cid = (col.get("id") or "").strip()
        if name and cid:
            by_name[name] = cid

    events_id = ""
    for name, cid in by_name.items():
        if name in EVENTS_COLLECTION_NAMES:
            events_id = cid
            break

    related: dict[str, str] = {}
    for spec in RELATED_COLLECTION_SPECS:
        for wf_name in spec["webflow_names"]:
            cid = by_name.get(wf_name.lower())
            if cid:
                related[spec["key"]] = cid
                break
    return events_id, related


def _primary_name_slug(field_map: dict[str, dict[str, str]]) -> str:
    if "name" in field_map:
        return "name"
    for display in (
        "Events",
        "Location",
        "Industry",
        "Format",
        "Audience Segment",
        "amount range",
        "Amount Range",
        "Name",
    ):
        info = field_map.get(display)
        if info and info.get("slug"):
            return info["slug"]
    for info in field_map.values():
        slug = (info.get("slug") or "").strip()
        if slug and slug != "slug":
            return slug
    return "name"


def list_collection_items(
    *,
    token: str,
    collection_id: str,
    locale_id: str = "",
) -> list[dict[str, Any]]:
    """Paginate all CMS items in a collection (staged + live).

    After deletes/publishes, Webflow often returns an empty staged list while
    live items still exist and reserve slugs. Matching requires both lists.
    """
    items, _ = list_collection_items_resolved_locale(
        token=token, collection_id=collection_id, locale_id=locale_id
    )
    return items


def list_collection_items_resolved_locale(
    *,
    token: str,
    collection_id: str,
    locale_id: str = "",
) -> tuple[list[dict[str, Any]], str]:
    """List items and return (items, locale_id that Webflow accepted).

    Related lookup collections are often not localized. When Webflow rejects the
    cmsLocaleId with \"Locale not found\", retry without a locale.

    Merges staged and live item lists so slug uniqueness conflicts can resolve
    to an existing live item id for PATCH.
    """
    if not locale_id:
        staged = _list_collection_items_page(
            token=token, collection_id=collection_id, locale_id=""
        )
        return _merge_staged_and_live_items(
            token=token,
            collection_id=collection_id,
            locale_id="",
            staged=staged,
        ), ""
    try:
        staged = _list_collection_items_page(
            token=token, collection_id=collection_id, locale_id=locale_id
        )
        return _merge_staged_and_live_items(
            token=token,
            collection_id=collection_id,
            locale_id=locale_id,
            staged=staged,
        ), locale_id
    except WebflowAPIError as exc:
        if _is_locale_not_found_error(exc):
            logger.info(
                "Collection %s rejected locale %s; listing without locale",
                collection_id,
                locale_id,
            )
            staged = _list_collection_items_page(
                token=token, collection_id=collection_id, locale_id=""
            )
            return _merge_staged_and_live_items(
                token=token,
                collection_id=collection_id,
                locale_id="",
                staged=staged,
            ), ""
        raise


def _merge_staged_and_live_items(
    *,
    token: str,
    collection_id: str,
    locale_id: str,
    staged: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Prefer staged drafts when both exist; keep live-only items for matching."""
    by_id: dict[str, dict[str, Any]] = {}
    try:
        live = _list_collection_items_page(
            token=token,
            collection_id=collection_id,
            locale_id=locale_id,
            live=True,
        )
    except WebflowAPIError as exc:
        # Some tokens/collections may not expose /items/live — fall back to staged.
        if exc.status_code in (404, 403, 401):
            logger.info(
                "Live items unavailable for %s (%s); using staged list only",
                collection_id,
                exc.status_code,
            )
            return staged
        # Locale errors on live: retry without locale once.
        if locale_id and _is_locale_not_found_error(exc):
            try:
                live = _list_collection_items_page(
                    token=token,
                    collection_id=collection_id,
                    locale_id="",
                    live=True,
                )
            except WebflowAPIError:
                return staged
        else:
            logger.warning("Could not list live items for %s: %s", collection_id, exc)
            return staged

    for item in live:
        item_id = (item.get("id") or "").strip()
        if item_id:
            by_id[item_id] = item
    for item in staged:
        item_id = (item.get("id") or "").strip()
        if item_id:
            by_id[item_id] = item
    return list(by_id.values())


def _list_collection_items_page(
    *,
    token: str,
    collection_id: str,
    locale_id: str = "",
    live: bool = False,
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    offset = 0
    limit = 100
    params: dict[str, Any] = {"limit": limit, "offset": offset}
    if locale_id:
        params["cmsLocaleId"] = locale_id
    path = (
        f"/collections/{collection_id}/items/live"
        if live
        else f"/collections/{collection_id}/items"
    )
    while True:
        params["offset"] = offset
        data = _request(
            "GET",
            path,
            token=token,
            params=params,
        )
        batch = data.get("items") or []
        if not isinstance(batch, list):
            break
        items.extend(batch)
        if len(batch) < limit:
            break
        offset += limit
        if offset > 5000:
            break
    return items


def _item_display_name(item: dict[str, Any], name_slug: str) -> str:
    field_data = item.get("fieldData") or {}
    if not isinstance(field_data, dict):
        return ""
    value = field_data.get(name_slug) or field_data.get("name") or ""
    return str(value).strip()


def sync_related_lookup_collections(
    *,
    token: str,
    locale_id: str,
    related_ids: dict[str, str],
    rows: list[dict[str, str]],
) -> tuple[dict[str, dict[str, str]], dict[str, Any]]:
    """
    Upsert unique sheet values into related collections.

    Returns (reference_maps, stats) where reference_maps is:
      { sheet_column: { normalized_name: item_id } }
    """
    reference_maps: dict[str, dict[str, str]] = {}
    stats: dict[str, Any] = {"collections": {}, "created": 0, "updated": 0, "errors": []}

    for spec in RELATED_COLLECTION_SPECS:
        collection_id = (related_ids.get(spec["key"]) or "").strip()
        sheet_column = spec["sheet_column"]
        if not collection_id:
            continue

        needed: set[str] = set()
        for row in rows:
            val = (row.get(sheet_column) or "").strip()
            if val:
                needed.add(val)

        if not needed:
            reference_maps[sheet_column] = {}
            stats["collections"][spec["key"]] = {
                "collection_id": collection_id,
                "needed": 0,
                "created": 0,
                "existing": 0,
            }
            continue

        # Lookup collections are often unlocalized; Events may use a cmsLocaleId
        # that related collections reject. Use the locale Webflow actually accepts.
        try:
            field_map = fetch_collection_field_map(
                token=token, collection_id=collection_id, use_cache=False
            )
            name_slug = _primary_name_slug(field_map)
            existing_items, effective_locale = list_collection_items_resolved_locale(
                token=token,
                collection_id=collection_id,
                locale_id=locale_id,
            )
        except WebflowAPIError as exc:
            stats["errors"].append(
                {"event": f"*{spec['key']}*", "error": str(exc)}
            )
            continue

        name_to_id: dict[str, str] = {}

        def _remember_lookup(label: str, item_id: str) -> None:
            if not item_id:
                return
            for candidate in (
                label,
                _display_name_to_slug(label),
                _humanize_lookup_label(label),
            ):
                key = _norm_lookup_key(candidate)
                if key:
                    name_to_id[key] = item_id

        for item in existing_items:
            item_id = (item.get("id") or "").strip()
            label = _item_display_name(item, name_slug)
            field_data = item.get("fieldData") or {}
            item_slug = ""
            if isinstance(field_data, dict):
                item_slug = str(field_data.get("slug") or "").strip()
                # Also index secondary label fields (format / location / amount-range).
                for extra in (
                    "format",
                    "location",
                    "industry",
                    "amount-range",
                    "audiences-segment",
                    "audience-segment",
                    "city",
                ):
                    extra_val = str(field_data.get(extra) or "").strip()
                    if extra_val:
                        _remember_lookup(extra_val, item_id)
            if item_id and label:
                _remember_lookup(label, item_id)
            if item_id and item_slug:
                _remember_lookup(item_slug, item_id)

        created = 0
        updated = 0
        publish_ids: list[str] = []
        client = WebflowCMSSync(
            token=token,
            collection_id=collection_id,
            locale_id=effective_locale,
        )

        for label in sorted(needed, key=lambda s: s.lower()):
            key = _norm_lookup_key(label)
            slug = _display_name_to_slug(label) or f"item-{created + updated + 1}"
            display_name = _humanize_lookup_label(label) or label

            existing_id = name_to_id.get(key) or name_to_id.get(_norm_lookup_key(slug))
            field_data: dict[str, Any] = {name_slug: display_name}
            if "name" in field_map and name_slug != "name":
                field_data["name"] = display_name
            if "slug" in field_map:
                field_data["slug"] = slug
            # Fill related custom fields from the directory value.
            for extra_slug in (
                "format",
                "location",
                "industry",
                "amount-range",
                "audiences-segment",
                "audience-segment",
                "city",
            ):
                if extra_slug in field_map and extra_slug not in field_data:
                    field_data[extra_slug] = display_name

            try:
                result = client._write_item(
                    item_id=existing_id or "",
                    field_data=field_data,
                    is_archived=False,
                    is_draft=False,
                    row={},
                )
                new_id = (result.get("id") or "").strip()
                if new_id:
                    _remember_lookup(label, new_id)
                    _remember_lookup(display_name, new_id)
                    _remember_lookup(slug, new_id)
                    publish_ids.append(new_id)
                    if existing_id:
                        updated += 1
                        stats["updated"] = int(stats.get("updated") or 0) + 1
                    else:
                        created += 1
                        stats["created"] += 1
            except WebflowAPIError as exc:
                # Slug already exists but list/index missed it — resolve and reuse.
                if _is_unique_slug_conflict(exc):
                    # Wrong locale can yield an empty index while the slug exists.
                    client.locale_id = ""
                    client._slug_to_id = None
                    found = client._find_existing_item_id(
                        {"name": display_name, "slug": slug},
                        {"Events": display_name, "Slug": slug},
                    )
                    if not found:
                        try:
                            relisted, _ = list_collection_items_resolved_locale(
                                token=token,
                                collection_id=collection_id,
                                locale_id="",
                            )
                            for item in relisted:
                                fd = item.get("fieldData") or {}
                                if not isinstance(fd, dict):
                                    continue
                                item_slug = str(fd.get("slug") or "").strip()
                                item_name = _item_display_name(item, name_slug)
                                if (
                                    _norm_lookup_key(item_slug) == _norm_lookup_key(slug)
                                    or _norm_lookup_key(item_name) == key
                                ):
                                    found = (item.get("id") or "").strip()
                                    break
                        except WebflowAPIError:
                            found = ""
                    if found:
                        try:
                            result = client._write_item(
                                item_id=found,
                                field_data=field_data,
                                is_archived=False,
                                is_draft=False,
                                row={},
                            )
                            new_id = (result.get("id") or found).strip()
                            _remember_lookup(label, new_id)
                            _remember_lookup(slug, new_id)
                            publish_ids.append(new_id)
                            updated += 1
                            stats["updated"] = int(stats.get("updated") or 0) + 1
                            continue
                        except WebflowAPIError as patch_exc:
                            exc = patch_exc
                if len(stats["errors"]) < 25:
                    stats["errors"].append(
                        {"event": f"{spec['key']}:{label}", "error": str(exc)}
                    )

        if publish_ids:
            try:
                client.publish_items(publish_ids)
            except WebflowAPIError as exc:
                stats["errors"].append(
                    {"event": f"*{spec['key']}-publish*", "error": str(exc)}
                )

        reference_maps[sheet_column] = name_to_id
        stats["collections"][spec["key"]] = {
            "collection_id": collection_id,
            "needed": len(needed),
            "created": created,
            "updated": updated,
            "existing": max(0, len(needed) - created),
        }

    return reference_maps, stats


def _display_name_to_slug(name: str) -> str:
    slug = (name or "").lower().strip()
    slug = re.sub(r"[^\w\s/-]", "", slug)
    slug = re.sub(r"[\s_/]+", "-", slug)
    return slug.strip("-")


def _headers(token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "accept": "application/json",
        "content-type": "application/json",
    }


def _format_webflow_error(
    method: str,
    path: str,
    *,
    status_code: int,
    body: Any,
) -> str:
    detail = ""
    if isinstance(body, dict):
        detail = (body.get("message") or "").strip()
        details = body.get("details")
        if isinstance(details, list) and details:
            bits = []
            for item in details[:5]:
                if isinstance(item, dict):
                    param = item.get("param") or item.get("field") or ""
                    desc = item.get("description") or item.get("message") or ""
                    bits.append(f"{param}: {desc}".strip(": "))
                else:
                    bits.append(str(item))
            if bits:
                detail = f"{detail} ({'; '.join(bits)})".strip()
        elif not detail and details:
            detail = str(details)
    elif isinstance(body, str):
        detail = body.strip()

    message = f"Webflow API {method} {path} failed: {status_code}"
    if detail:
        message = f"{message} — {detail}"

    if status_code == 401:
        message += (
            " Check that your Webflow Site API token is valid and has not been revoked."
        )
    elif status_code == 403:
        message += (
            " Generate a new Site API token in Webflow: Site settings → "
            "Apps & integrations → API access. Enable scopes cms:read, cms:write, "
            "and sites:publish. The token must belong to the site that owns this "
            "collection (you cannot add scopes to an existing token)."
        )
    elif status_code == 404:
        message += " Verify the Events collection ID matches your Webflow site."
    elif status_code == 409:
        detail_l = detail.lower()
        if "allowed on your current plan" in detail_l or "cms hosting" in detail_l:
            message = (
                "Webflow CMS item limit reached on your current plan. "
                "In Webflow: Site settings → Site plan / Hosting → add CMS Hosting "
                "(or upgrade the plan), then retry the push. "
                "Existing items can still be updated; new events cannot be created until then."
            )
        else:
            message += (
                " A CMS item with the same slug may already exist, or the site "
                "hit a Webflow limit."
            )

    return message


def _request(
    method: str,
    path: str,
    *,
    token: str,
    params: dict | None = None,
    json_body: dict | None = None,
    timeout: int = 60,
) -> dict:
    url = f"{WEBFLOW_API}{path}"
    response = requests.request(
        method,
        url,
        headers=_headers(token),
        params=params,
        json=json_body,
        timeout=timeout,
    )
    if response.status_code >= 400:
        try:
            body = response.json()
        except ValueError:
            body = response.text
        raise WebflowAPIError(
            _format_webflow_error(
                method, path, status_code=response.status_code, body=body
            ),
            status_code=response.status_code,
            body=body,
        )
    if response.status_code == 204 or not response.content:
        return {}
    return response.json()


def fetch_collection_field_map(
    *,
    token: str,
    collection_id: str,
    use_cache: bool = True,
) -> dict[str, dict[str, str]]:
    cache_key = FIELD_MAP_CACHE_KEY.format(collection_id=collection_id)
    if use_cache:
        cached = cache.get(cache_key)
        if cached:
            return cached

    data = _request("GET", f"/collections/{collection_id}", token=token)
    field_map: dict[str, dict[str, str]] = {}
    for field in data.get("fields") or []:
        display = (field.get("displayName") or "").strip()
        slug = (field.get("slug") or "").strip()
        field_type = (field.get("type") or "").strip()
        if not slug:
            continue
        info = {"slug": slug, "type": field_type}
        if display:
            field_map[display] = info
        field_map[slug] = info

    if use_cache:
        cache.set(cache_key, field_map, FIELD_MAP_CACHE_TTL)
    return field_map


def list_site_collections(*, token: str, site_id: str) -> list[dict[str, str]]:
    data = _request("GET", f"/sites/{site_id}/collections", token=token)
    return [
        {
            "id": (col.get("id") or ""),
            "name": (col.get("displayName") or col.get("singularName") or ""),
            "slug": (col.get("slug") or ""),
        }
        for col in (data.get("collections") or [])
    ]


def verify_webflow_access(
    integration: EventDirectorySheetIntegration | None = None,
    *,
    token_override: str | None = None,
) -> dict[str, Any]:
    """Validate token, site access, and Events collection permissions."""
    token, collection_id, locale_id = webflow_config(integration)
    if token_override:
        token = token_override.strip()
    if not token:
        raise ValueError(
            "Webflow site API token is not configured. Paste a Site API token "
            "from Webflow (Site settings → Apps & integrations → API access)."
        )

    sites_data = _request("GET", "/sites", token=token)
    sites = [
        {
            "id": (site.get("id") or ""),
            "name": (site.get("displayName") or site.get("shortName") or ""),
        }
        for site in (sites_data.get("sites") or [])
    ]
    if not sites:
        raise ValueError(
            "Webflow token is valid but no sites were returned. "
            "Use a Site API token from the target site's settings."
        )

    site_id = sites[0]["id"]
    collections = list_site_collections(token=token, site_id=site_id)
    detected_events_id, related = detect_related_collections(collections)

    collection_id, collection_label = resolve_events_collection_id(
        token=token,
        saved_collection_id=collection_id,
        collections=collections,
    )

    # Merge / refresh related collection IDs from site (auto-detect by name).
    if integration is not None:
        merged = dict(integration.webflow_related_collections or {})
        merged.update(related)
        integration.webflow_related_collections = merged
        if collection_id:
            integration.webflow_collection_id = collection_id
        integration.save(
            update_fields=[
                "webflow_related_collections",
                "webflow_collection_id",
                "updated_at",
            ]
        )
        related = merged

    if not collection_id:
        raise ValueError(
            "Webflow Events collection ID is not configured. "
            "Open CMS → Events → Collection settings and copy the Collection ID."
        )

    collection = None
    try:
        collection = _request("GET", f"/collections/{collection_id}", token=token)
    except WebflowAPIError as exc:
        if exc.status_code != 404:
            raise
        available = ", ".join(
            f'{c["name"]} ({c["id"]})' for c in collections if c.get("id")
        ) or "(none)"
        events_match = next(
            (c for c in collections if (c.get("name") or "").lower() == "events"),
            None,
        )
        hint = (
            f' Did you mean the "Events" collection ({events_match["id"]})?'
            if events_match
            else ""
        )
        raise ValueError(
            f'Collection ID "{collection_id}" was not found on site '
            f'"{sites[0]["name"]}". Available collections: {available}.{hint} '
            "In Webflow: CMS → Events → Collection settings → copy Collection ID "
            "(not Event prices or other collections)."
        ) from exc

    fields = collection.get("fields") or []
    related_labels = {
        spec["key"]: next(iter(spec["webflow_names"]))
        for spec in RELATED_COLLECTION_SPECS
    }
    related_named = [
        {
            "key": key,
            "label": related_labels.get(key, key),
            "id": cid,
        }
        for key, cid in related.items()
        if cid
    ]

    return {
        "ok": True,
        "sites": sites,
        "site_id": site_id,
        "collections": collections,
        "collection_id": collection_id,
        "collection_name": collection.get("displayName") or collection_label or "",
        "field_count": len(fields),
        "locale_id": locale_id,
        "related_collections": related,
        "related_collections_detail": related_named,
        "related_collection_labels": related_labels,
        "detected_events_collection_id": detected_events_id,
    }


def _resolve_field_slug(sheet_column: str, field_map: dict[str, dict[str, str]]) -> str | None:
    """Return a collection field slug only when it exists on the Webflow collection."""
    if sheet_column in _META_COLUMNS:
        return None
    if sheet_column in field_map:
        return field_map[sheet_column]["slug"]
    fallback = _SHEET_COLUMN_SLUG_FALLBACK.get(sheet_column)
    if fallback and fallback in field_map:
        return fallback
    # Webflow reserves some SEO slugs (e.g. event-dates, meta-title) so custom
    # fields may be created as event-dates-2 / meta-title-2.
    if fallback and f"{fallback}-2" in field_map:
        return f"{fallback}-2"
    # Known typo on some collections (sponorship vs sponsorship).
    if fallback == "sponsorship-pack-url" and "sponorship-pack-url" in field_map:
        return "sponorship-pack-url"
    guessed = _display_name_to_slug(sheet_column)
    if guessed and guessed in field_map:
        return guessed
    if guessed and f"{guessed}-2" in field_map:
        return f"{guessed}-2"
    return None


def _format_field_value(value: str, field_type: str) -> Any:
    text = (value or "").strip()
    if not text:
        return None
    if field_type in _SKIP_FIELD_TYPES:
        return None
    if field_type == "Image":
        if not text.lower().startswith(("http://", "https://")):
            return None
        return {"url": text}
    if field_type == "Number":
        try:
            if "." in text:
                return float(text.replace(",", ""))
            return int(text.replace(",", ""))
        except ValueError:
            return None
    if field_type in ("PlainText", "RichText", "Link", "Email", "Phone", "Date", "DateTime"):
        return text
    if field_type == "Switch":
        return _truthy(text)
    # Unknown types: only send simple strings (avoid breaking the whole item).
    if field_type:
        return None
    return text


def map_sheet_row_to_webflow_fields(
    row: dict[str, str],
    field_map: dict[str, dict[str, str]],
    *,
    core_only: bool = False,
    reference_maps: dict[str, dict[str, str]] | None = None,
) -> dict[str, Any]:
    field_data: dict[str, Any] = {}
    columns = list(WEBFLOW_EXPORT_COLUMNS) + [
        col for col in row if col not in WEBFLOW_EXPORT_COLUMNS and not col.startswith("_")
    ]
    seen_slugs: set[str] = set()
    core_slugs = {"name", "slug"}
    reference_maps = reference_maps or {}

    for column in columns:
        if column.startswith("_"):
            continue
        slug = _resolve_field_slug(column, field_map)
        if not slug or slug in seen_slugs:
            continue
        if core_only and slug not in core_slugs:
            continue
        raw_value = row.get(column, "")
        if not (raw_value or "").strip():
            continue
        field_type = (field_map.get(slug) or {}).get("type", "PlainText")

        if field_type in ("Reference", "MultiReference"):
            lookup = reference_maps.get(column) or {}
            # Also try matching via configured related specs field slugs.
            if not lookup:
                for spec in RELATED_COLLECTION_SPECS:
                    if slug in spec["event_field_slugs"] or column == spec["sheet_column"]:
                        lookup = reference_maps.get(spec["sheet_column"]) or {}
                        break
            parts = [p.strip() for p in str(raw_value).split(",") if p.strip()]
            ids: list[str] = []
            for part in parts:
                item_id = lookup.get(_norm_lookup_key(part))
                if item_id:
                    ids.append(item_id)
            if not ids:
                continue
            field_data[slug] = ids[0] if field_type == "Reference" else ids
            seen_slugs.add(slug)
            continue

        formatted = _format_field_value(str(raw_value), field_type)
        if formatted is not None:
            field_data[slug] = formatted
            seen_slugs.add(slug)

    # Webflow requires name + slug on CMS items.
    if "name" not in field_data and (row.get("Events") or "").strip():
        if "name" in field_map or not field_map:
            field_data["name"] = row["Events"].strip()
    if "slug" not in field_data and (row.get("Slug") or "").strip():
        if "slug" in field_map or not field_map:
            field_data["slug"] = row["Slug"].strip()

    return field_data


def _item_flags(row: dict[str, str]) -> tuple[bool, bool]:
    archived = _truthy(row.get("Archived", ""))
    draft = _truthy(row.get("Draft", ""))
    return archived, draft


class WebflowCMSSync:
    def __init__(
        self,
        *,
        token: str,
        collection_id: str,
        locale_id: str = "",
        reference_maps: dict[str, dict[str, str]] | None = None,
    ):
        self.token = token
        self.collection_id = collection_id
        self.locale_id = locale_id
        self.reference_maps = reference_maps or {}
        # Always refresh field map on a push so schema changes don't stick in cache.
        self.field_map = fetch_collection_field_map(
            token=token,
            collection_id=collection_id,
            use_cache=False,
        )
        self._slug_to_id: dict[str, str] | None = None

    def _locale_params(self) -> dict[str, str]:
        if self.locale_id:
            return {"cmsLocaleId": self.locale_id}
        return {}

    def _drop_locale_and_retry(self, exc: WebflowAPIError) -> bool:
        """Clear locale when this collection rejects cmsLocaleId; caller should retry."""
        if self.locale_id and _is_locale_not_found_error(exc):
            logger.info(
                "Dropping cmsLocaleId %s for collection %s after locale error",
                self.locale_id,
                self.collection_id,
            )
            self.locale_id = ""
            return True
        return False

    def _unpublish_live_items(self, item_ids: list[str]) -> bool:
        """Unpublish live items so their slugs can be reused on create.

        Webflow often keeps live-only rows after staged deletes; staged/live PATCH
        then 404s while unique-slug validation still blocks creates.
        """
        cleaned = [i for i in dict.fromkeys(item_ids) if i]
        if not cleaned:
            return False
        try:
            _request(
                "DELETE",
                f"/collections/{self.collection_id}/items/live",
                token=self.token,
                json_body={"items": [{"id": i} for i in cleaned]},
            )
            if self._slug_to_id is not None:
                drop = set(cleaned)
                self._slug_to_id = {
                    k: v for k, v in self._slug_to_id.items() if v not in drop
                }
            logger.info(
                "Unpublished %s live Webflow item(s) in %s to free slug(s)",
                len(cleaned),
                self.collection_id,
            )
            return True
        except WebflowAPIError as exc:
            logger.warning(
                "Could not unpublish live items %s in %s: %s",
                cleaned,
                self.collection_id,
                exc,
            )
            return False

    def _ensure_slug_index(self) -> dict[str, str]:
        """Build slug/name → item id map so we update existing CMS rows instead of creating."""
        if self._slug_to_id is not None:
            return self._slug_to_id
        index: dict[str, str] = {}
        try:
            items = list_collection_items(
                token=self.token,
                collection_id=self.collection_id,
                locale_id=self.locale_id,
            )
        except WebflowAPIError as exc:
            if self._drop_locale_and_retry(exc):
                try:
                    items = list_collection_items(
                        token=self.token,
                        collection_id=self.collection_id,
                        locale_id="",
                    )
                except WebflowAPIError as retry_exc:
                    logger.warning(
                        "Could not list Webflow items for slug index: %s", retry_exc
                    )
                    self._slug_to_id = {}
                    return self._slug_to_id
            else:
                logger.warning("Could not list Webflow items for slug index: %s", exc)
                self._slug_to_id = {}
                return self._slug_to_id

        for item in items:
            item_id = (item.get("id") or "").strip()
            if not item_id:
                continue
            field_data = item.get("fieldData") or {}
            if not isinstance(field_data, dict):
                continue
            slug = str(field_data.get("slug") or "").strip().lower()
            name = str(field_data.get("name") or "").strip().lower()
            if slug:
                index[slug] = item_id
                index[_norm_lookup_key(slug)] = item_id
            if name:
                index[name] = item_id
                index[_norm_lookup_key(name)] = item_id
        self._slug_to_id = index
        return index

    def _find_existing_item_id(
        self, field_data: dict[str, Any], row: dict[str, str]
    ) -> str:
        index = self._ensure_slug_index()
        slug = str(field_data.get("slug") or row.get("Slug") or "").strip().lower()
        name = str(field_data.get("name") or row.get("Events") or "").strip().lower()
        for candidate in (slug, _norm_lookup_key(slug), name, _norm_lookup_key(name)):
            if candidate and candidate in index:
                return index[candidate]
        return ""

    def _remember_item(self, *, item_id: str, field_data: dict[str, Any], row: dict[str, str]) -> None:
        if not item_id:
            return
        if self._slug_to_id is None:
            self._slug_to_id = {}
        slug = str(field_data.get("slug") or row.get("Slug") or "").strip().lower()
        name = str(field_data.get("name") or row.get("Events") or "").strip().lower()
        if slug:
            self._slug_to_id[slug] = item_id
        if name:
            self._slug_to_id[name] = item_id

    def _write_item(
        self,
        *,
        item_id: str,
        field_data: dict[str, Any],
        is_archived: bool,
        is_draft: bool,
        row: dict[str, str],
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "fieldData": field_data,
            "isArchived": is_archived,
            "isDraft": is_draft,
        }

        def _patch(path: str, *, payload: dict[str, Any]) -> dict[str, Any]:
            _request(
                "PATCH",
                path,
                token=self.token,
                params=self._locale_params(),
                json_body=payload,
            )
            self._remember_item(item_id=item_id, field_data=field_data, row=row)
            return {
                "id": item_id,
                "created": False,
                "updated": True,
                "archived": is_archived,
                "draft": is_draft,
                "sheet_row_index": row.get("_sheet_row_index"),
            }

        def _do_write() -> dict[str, Any]:
            if item_id:
                staged_path = f"/collections/{self.collection_id}/items/{item_id}"
                try:
                    return _patch(staged_path, payload=body)
                except WebflowAPIError as exc:
                    # Live-only items 404 on staged endpoints after deletes/publishes.
                    if exc.status_code == 404:
                        live_path = f"{staged_path}/live"
                        live_body = {
                            "fieldData": field_data,
                            "isArchived": is_archived,
                        }
                        try:
                            outcome = _patch(live_path, payload=live_body)
                            outcome["live"] = True
                            return outcome
                        except WebflowAPIError as live_exc:
                            # Some sites allow GET /live but not PATCH /live. Unpublish
                            # to free the slug, then create a fresh staged item.
                            if live_exc.status_code == 404:
                                if self._unpublish_live_items([item_id]):
                                    return self._write_item(
                                        item_id="",
                                        field_data=field_data,
                                        is_archived=is_archived,
                                        is_draft=is_draft,
                                        row={**row, "Item ID": ""},
                                    )
                            if self._drop_locale_and_retry(live_exc):
                                try:
                                    outcome = _patch(live_path, payload=live_body)
                                    outcome["live"] = True
                                    return outcome
                                except WebflowAPIError:
                                    pass
                            raise live_exc
                    raise

            result = _request(
                "POST",
                f"/collections/{self.collection_id}/items",
                token=self.token,
                params=self._locale_params(),
                json_body=body,
            )
            new_id = (result.get("id") or "").strip()
            self._remember_item(item_id=new_id, field_data=field_data, row=row)
            return {
                "id": new_id,
                "created": True,
                "updated": False,
                "archived": is_archived,
                "draft": is_draft,
                "sheet_row_index": row.get("_sheet_row_index"),
            }

        try:
            return _do_write()
        except WebflowAPIError as exc:
            if self._drop_locale_and_retry(exc):
                return _do_write()
            raise

    def upsert_item(self, row: dict[str, str]) -> dict[str, Any]:
        item_id = (row.get("Item ID") or "").strip()
        original_item_id = item_id
        field_data = map_sheet_row_to_webflow_fields(
            row,
            self.field_map,
            reference_maps=self.reference_maps,
        )
        is_archived, is_draft = _item_flags(row)

        if not (field_data.get("name") or "").strip() and not (row.get("Events") or "").strip():
            raise WebflowAPIError("Row has no event name — skipped.")

        # Ensure required CMS fields exist even if collection uses custom display names.
        if "name" not in field_data and (row.get("Events") or "").strip():
            field_data["name"] = row["Events"].strip()
        if "slug" not in field_data and (row.get("Slug") or "").strip():
            field_data["slug"] = row["Slug"].strip()

        # Drop stale Item IDs before PATCH — old exports / wrong-site IDs 404 otherwise.
        # Live-only items 404 on staged GET but exist on /live — keep those IDs.
        if item_id:
            try:
                _request(
                    "GET",
                    f"/collections/{self.collection_id}/items/{item_id}",
                    token=self.token,
                    params=self._locale_params(),
                )
            except WebflowAPIError as exc:
                if exc.status_code == 404:
                    try:
                        _request(
                            "GET",
                            f"/collections/{self.collection_id}/items/{item_id}/live",
                            token=self.token,
                            params=self._locale_params(),
                        )
                    except WebflowAPIError as live_exc:
                        if live_exc.status_code == 404 or _is_locale_not_found_error(
                            live_exc
                        ):
                            logger.info(
                                "Webflow item %s missing in collection %s — will match by slug",
                                item_id,
                                self.collection_id,
                            )
                            item_id = ""
                            row = {**row, "Item ID": ""}
                        else:
                            raise
                elif _is_locale_not_found_error(exc):
                    logger.info(
                        "Webflow item %s locale invalid in collection %s — will match by slug",
                        item_id,
                        self.collection_id,
                    )
                    item_id = ""
                    row = {**row, "Item ID": ""}
                else:
                    raise

        # Prefer updating an existing CMS item (by slug/name) over creating —
        # sites on free/limited plans cannot create past the CMS item cap.
        if not item_id:
            item_id = self._find_existing_item_id(field_data, row)
            if item_id:
                logger.info(
                    "Matched existing Webflow item %s by slug/name for %r",
                    item_id,
                    field_data.get("name") or row.get("Events"),
                )

        def _create_fresh(*, data: dict[str, Any] | None = None) -> dict[str, Any]:
            return self._write_item(
                item_id="",
                field_data=data or field_data,
                is_archived=is_archived,
                is_draft=is_draft,
                row={**row, "Item ID": ""},
            )

        def _update_existing(existing: str, *, data: dict[str, Any] | None = None) -> dict[str, Any]:
            outcome = self._write_item(
                item_id=existing,
                field_data=data or field_data,
                is_archived=is_archived,
                is_draft=is_draft,
                row=row,
            )
            outcome["id_changed"] = existing != original_item_id
            return outcome

        try:
            outcome = self._write_item(
                item_id=item_id,
                field_data=field_data,
                is_archived=is_archived,
                is_draft=is_draft,
                row=row,
            )
            # Flag that platform should store this item id if it changed.
            if outcome.get("id") and outcome["id"] != original_item_id:
                outcome["id_changed"] = True
            return outcome
        except WebflowAPIError as exc:
            # Duplicate slug / plan conflict on create → refresh index and PATCH.
            if exc.status_code in (400, 409) and (
                not item_id or _is_unique_slug_conflict(exc) or exc.status_code == 409
            ):
                self._slug_to_id = None
                existing = self._find_existing_item_id(field_data, row)
                if existing:
                    try:
                        return _update_existing(existing)
                    except WebflowAPIError as patch_exc:
                        exc = patch_exc

            if item_id and exc.status_code in (404, 400):
                self._slug_to_id = None
                existing = self._find_existing_item_id(field_data, row)
                if existing and existing != item_id:
                    try:
                        return _update_existing(existing)
                    except WebflowAPIError:
                        pass
                try:
                    return _create_fresh()
                except WebflowAPIError as create_exc:
                    if create_exc.status_code in (409, 400):
                        self._slug_to_id = None
                        existing = self._find_existing_item_id(field_data, row)
                        if existing:
                            return _update_existing(existing)
                    if create_exc.status_code == 404 and self.locale_id:
                        saved_locale = self.locale_id
                        self.locale_id = ""
                        try:
                            return _create_fresh()
                        except WebflowAPIError as no_locale_exc:
                            if _is_unique_slug_conflict(no_locale_exc):
                                self._slug_to_id = None
                                existing = self._find_existing_item_id(field_data, row)
                                if existing:
                                    return _update_existing(existing)
                            exc = no_locale_exc
                        finally:
                            self.locale_id = saved_locale
                    else:
                        exc = create_exc

            # Validation often comes from Option/Reference/Image fields — retry
            # updating an existing item with core fields only. Never create a
            # name/slug-only draft (that produced empty probe-like duplicates).
            if exc.status_code in (400, 422):
                core = map_sheet_row_to_webflow_fields(
                    row,
                    self.field_map,
                    core_only=True,
                    reference_maps=self.reference_maps,
                )
                if "name" not in core and (row.get("Events") or "").strip():
                    core["name"] = row["Events"].strip()
                if "slug" not in core and (row.get("Slug") or "").strip():
                    core["slug"] = row["Slug"].strip()
                if core.get("name") and core != field_data:
                    self._slug_to_id = None
                    existing = self._find_existing_item_id(core, row)
                    if existing:
                        try:
                            return _update_existing(existing, data=core)
                        except WebflowAPIError as core_exc:
                            exc = core_exc
            raise

    def archive_item(self, item_id: str) -> None:
        _request(
            "PATCH",
            f"/collections/{self.collection_id}/items/{item_id}",
            token=self.token,
            params=self._locale_params(),
            json_body={"isArchived": True},
        )

    def publish_items(self, item_ids: list[str]) -> int:
        published = 0
        unique_ids = [i for i in dict.fromkeys(item_ids) if i]
        for offset in range(0, len(unique_ids), PUBLISH_BATCH_SIZE):
            batch = unique_ids[offset : offset + PUBLISH_BATCH_SIZE]

            def _do_publish(batch_ids: list[str] = batch) -> None:
                _request(
                    "POST",
                    f"/collections/{self.collection_id}/items/publish",
                    token=self.token,
                    params=self._locale_params(),
                    json_body={"itemIds": batch_ids},
                )

            try:
                _do_publish()
            except WebflowAPIError as exc:
                if self._drop_locale_and_retry(exc):
                    _do_publish()
                else:
                    raise
            published += len(batch)
        return published


def sync_rows_to_webflow(
    integration: EventDirectorySheetIntegration,
    rows: list[dict[str, str]],
    *,
    client: WebflowCMSSync | None = None,
    sync_related: bool = True,
) -> dict[str, Any]:
    token, collection_id, locale_id = webflow_config(integration)
    if not token or not collection_id:
        return {
            "skipped": True,
            "reason": "Webflow is not configured (missing site token or collection ID).",
        }

    related_stats: dict[str, Any] = {}
    reference_maps: dict[str, dict[str, str]] = {}
    if sync_related and client is None:
        related_ids = dict(integration.webflow_related_collections or {})
        if related_ids:
            reference_maps, related_stats = sync_related_lookup_collections(
                token=token,
                locale_id=locale_id,
                related_ids=related_ids,
                rows=rows,
            )

    if client is None:
        try:
            client = WebflowCMSSync(
                token=token,
                collection_id=collection_id,
                locale_id=locale_id,
                reference_maps=reference_maps,
            )
        except WebflowAPIError as exc:
            return {
                "skipped": False,
                "phase": "failed",
                "created": 0,
                "updated": 0,
                "archived": 0,
                "published": 0,
                "errors": [{"event": "*setup*", "error": str(exc)}],
                "writebacks": [],
                "related": related_stats,
            }

    stats: dict[str, Any] = {
        "phase": "running",
        "created": 0,
        "updated": 0,
        "archived": 0,
        "published": 0,
        "errors": [],
        "writebacks": [],
        "processed": 0,
        "total": sum(1 for row in rows if (row.get("Events") or "").strip()),
    }
    publish_ids: list[str] = []

    def _persist_progress(*, force: bool = False) -> None:
        # Persist often enough for UI polling without hammering the DB.
        processed = stats["processed"]
        if force or processed == 1 or processed % 5 == 0:
            integration.last_webflow_sync_stats = {
                k: v for k, v in stats.items() if k != "writebacks"
            } | {"writeback_count": len(stats.get("writebacks") or [])}
            integration.save(update_fields=["last_webflow_sync_stats", "updated_at"])

    integration.last_webflow_sync_stats = {
        k: v for k, v in stats.items() if k != "writebacks"
    }
    integration.save(update_fields=["last_webflow_sync_stats", "updated_at"])

    for row in rows:
        name = (row.get("Events") or "").strip()
        if not name:
            continue
        try:
            outcome = client.upsert_item(row)
            if outcome.get("created"):
                stats["created"] += 1
            elif outcome.get("updated"):
                stats["updated"] += 1

            new_id = outcome.get("id")
            sheet_row = outcome.get("sheet_row_index")
            entry_id = row.get("_directory_entry_id")
            old_id = (row.get("Item ID") or "").strip()
            if new_id and (sheet_row or entry_id) and (
                outcome.get("created") or outcome.get("id_changed") or new_id != old_id
            ):
                wb: dict[str, Any] = {"item_id": new_id}
                if sheet_row:
                    wb["sheet_row_index"] = sheet_row
                if entry_id:
                    wb["entry_id"] = entry_id
                stats["writebacks"].append(wb)

            if outcome.get("archived"):
                stats["archived"] += 1
            elif outcome.get("id") and not outcome.get("draft"):
                publish_ids.append(outcome["id"])
        except WebflowAPIError as exc:
            logger.warning("Webflow upsert failed for %s: %s", name, exc)
            if len(stats["errors"]) < 25:
                stats["errors"].append({"event": name, "error": str(exc)})
        except Exception as exc:
            logger.exception("Webflow upsert failed for %s", name)
            if len(stats["errors"]) < 25:
                stats["errors"].append({"event": name, "error": str(exc)})
        finally:
            stats["processed"] += 1
            _persist_progress()

    try:
        stats["published"] = client.publish_items(publish_ids)
    except WebflowAPIError as exc:
        logger.warning("Webflow publish failed: %s", exc)
        stats["errors"].append({"event": "*publish*", "error": str(exc)})

    stats["attempted"] = stats["total"]
    stats["phase"] = "completed"
    if related_stats:
        stats["related"] = related_stats
        if related_stats.get("errors"):
            stats["errors"] = (stats.get("errors") or []) + related_stats["errors"][:10]
    _persist_progress(force=True)
    # Keep writebacks on final payload for sheet/directory callers.
    integration.last_webflow_sync_stats = {
        **{k: v for k, v in stats.items() if k != "writebacks"},
        "writeback_count": len(stats.get("writebacks") or []),
    }
    integration.save(update_fields=["last_webflow_sync_stats", "updated_at"])
    return stats


def _apply_directory_item_id_writebacks(writebacks: list[dict[str, Any]]) -> int:
    from apps.platform.models.event_directory import EventDirectoryEntry

    updated = 0
    for wb in writebacks:
        entry_id = wb.get("entry_id")
        item_id = (wb.get("item_id") or "").strip()
        if not entry_id or not item_id:
            continue
        count = EventDirectoryEntry.objects.filter(id=entry_id).update(
            source_item_id=item_id
        )
        updated += count
    return updated


def sync_directory_entries_to_webflow(
    integration: EventDirectorySheetIntegration,
    *,
    entry_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Push platform event-directory rows to Webflow (all, or a selected subset).

    Order:
      1) Upsert related collections (Locations, Industries, Formats, Audiences, Prices)
      2) Upsert Events with Reference fields linked to those items
    """
    from apps.platform.models.event_directory import EventDirectoryEntry
    from apps.platform.services.sheet_sync import entry_to_webflow_row

    token, collection_id, locale_id = webflow_config(integration)
    if not token:
        return {
            "skipped": True,
            "reason": (
                "Webflow is not configured. Save your Site API token and "
                "Events collection ID in integration settings."
            ),
        }

    sites_data = _request("GET", "/sites", token=token)
    site_id = ((sites_data.get("sites") or [{}])[0].get("id") or "").strip()
    collections = (
        list_site_collections(token=token, site_id=site_id) if site_id else []
    )
    detected_events_id, detected_related = detect_related_collections(collections)
    collection_id, events_name = resolve_events_collection_id(
        token=token,
        saved_collection_id=collection_id,
        collections=collections,
    )
    if collection_id and integration.webflow_collection_id != collection_id:
        integration.webflow_collection_id = collection_id

    related_ids = dict(integration.webflow_related_collections or {})
    related_ids.update({k: v for k, v in detected_related.items() if v})
    if (
        related_ids != (integration.webflow_related_collections or {})
        or integration.webflow_collection_id != collection_id
    ):
        integration.webflow_related_collections = related_ids
        integration.webflow_collection_id = collection_id
        integration.save(
            update_fields=[
                "webflow_related_collections",
                "webflow_collection_id",
                "updated_at",
            ]
        )

    if not collection_id:
        return {
            "skipped": True,
            "reason": (
                "Webflow Events collection ID is missing. Run Test Webflow access "
                "to auto-detect collections, or paste the Events collection ID."
            ),
        }

    resolved_locale = ensure_webflow_locale_id(token, locale_id, site_id=site_id or None)
    if resolved_locale and resolved_locale != integration.webflow_locale_id:
        integration.webflow_locale_id = resolved_locale
        integration.save(update_fields=["webflow_locale_id", "updated_at"])
        locale_id = resolved_locale

    from django.db.models import Q

    live = Q(status="published", review_status="approved")
    already_in_webflow = ~Q(source_item_id="") & ~Q(source_item_id__startswith="discovered:")
    qs = EventDirectoryEntry.objects.filter(live | already_in_webflow).order_by("name")
    cleaned_ids: list[str] = []
    if entry_ids is not None:
        cleaned_ids = [
            str(i).strip()
            for i in entry_ids
            if str(i).strip() and not str(i).startswith("new-")
        ]
        if not cleaned_ids:
            return {
                "skipped": False,
                "created": 0,
                "updated": 0,
                "archived": 0,
                "published": 0,
                "errors": [],
                "writebacks": [],
                "source": "platform_directory",
                "row_count": 0,
                "reason": "No saved events selected to push.",
            }
        qs = qs.filter(id__in=cleaned_ids)

    rows: list[dict[str, str]] = []
    for entry in qs:
        row = entry_to_webflow_row(entry)
        live_row = entry.status == "published" and entry.review_status == "approved"
        if not live_row:
            row["Draft"] = "true"
        if collection_id:
            row["Collection ID"] = collection_id
        if locale_id:
            row["Locale ID"] = locale_id
        row["_directory_entry_id"] = str(entry.id)
        rows.append(row)

    if not rows:
        return {
            "skipped": False,
            "created": 0,
            "updated": 0,
            "archived": 0,
            "published": 0,
            "errors": [],
            "writebacks": [],
            "source": "platform_directory",
            "row_count": 0,
            "reason": (
                "No matching events to push."
                if cleaned_ids
                else "No events in the platform directory to push."
            ),
        }

    # Mark related-sync phase for UI polling.
    selection_note = (
        f" ({len(rows)} selected)" if cleaned_ids else ""
    )
    integration.last_webflow_sync_stats = {
        "phase": "running",
        "message": (
            f"Syncing related collections then Events{selection_note}…"
        ),
        "processed": 0,
        "total": len(rows),
        "created": 0,
        "updated": 0,
        "published": 0,
        "errors": [],
        "entry_ids": cleaned_ids or None,
    }
    integration.save(update_fields=["last_webflow_sync_stats", "updated_at"])

    reference_maps, related_stats = sync_related_lookup_collections(
        token=token,
        locale_id=locale_id,
        related_ids=related_ids,
        rows=rows,
    )

    client = WebflowCMSSync(
        token=token,
        collection_id=collection_id,
        locale_id=locale_id,
        reference_maps=reference_maps,
    )
    # Related collections already synced above — don't double-run inside sync_rows.
    result = sync_rows_to_webflow(
        integration, rows, client=client, sync_related=False
    )
    result["related"] = related_stats
    if related_stats.get("errors"):
        result.setdefault("errors", []).extend(related_stats["errors"][:10])
    writebacks = result.get("writebacks") or []
    if writebacks:
        result["directory_writebacks"] = _apply_directory_item_id_writebacks(writebacks)
    result["source"] = "platform_directory"
    result["row_count"] = len(rows)
    result["related_collections"] = related_ids
    if cleaned_ids:
        result["entry_ids"] = cleaned_ids
    return result
