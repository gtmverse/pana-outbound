"""Spreadsheet view/export for the platform event directory."""

from __future__ import annotations

import csv

from common.csv_safety import SafeCsvWriter
import io
from typing import Any

from django.db.models import Q
from django.utils.text import slugify

from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.platform.services.csv_import import (
    PAYLOAD_FIELDS,
    row_to_entry_fields,
)

# Compact grid columns (Status maps to Archived/Draft on Webflow export).
DEFAULT_SHEET_COLUMNS: tuple[dict[str, str], ...] = (
    {"key": "name", "label": "Events"},
    {"key": "status", "label": "Status"},
    {"key": "url_health", "label": "URL health"},
    {"key": "event_dates_raw", "label": "Event Dates"},
    {"key": "location", "label": "Event Location"},
    {"key": "industry", "label": "Event Industry"},
    {"key": "format", "label": "Event Format"},
    {"key": "short_description", "label": "Short Description"},
    {"key": "organiser_name", "label": "Organiser Name"},
    {"key": "event_url", "label": "Event Website"},
    {"key": "ticket_url", "label": "Ticket URL"},
    {"key": "logo_url", "label": "Logo"},
    {"key": "audience_segment", "label": "Audience Segment"},
    {"key": "price_bracket", "label": "Event Price Bracket"},
    {"key": "registration_status", "label": "Registration Status"},
    {"key": "projected_attendees", "label": "Projected Attendees"},
    {"key": "ticket_price_entry", "label": "Ticket Price / Entry"},
    {"key": "who_should_attend", "label": "Who should attend"},
    {"key": "who_should_not_attend", "label": "Who should not attend"},
)

# Remaining Webflow CSV fields shown when "Advanced columns" is enabled.
ADVANCED_SHEET_COLUMNS: tuple[dict[str, str], ...] = (
    {"key": "slug", "label": "Slug"},
    {"key": "source_item_id", "label": "Item ID"},
    {"key": "meta_title", "label": "Meta Title"},
    {"key": "meta_description", "label": "Meta Description"},
    {"key": "event_description", "label": "Event Description"},
    {"key": "confirmed_attendees", "label": "Confirmed Attendees"},
    {"key": "speaker_count", "label": "Speaker Count"},
    {"key": "speaker_detail", "label": "Speaker Detail"},
    {"key": "ticket_price_detail", "label": "Ticket Price Detail"},
    {"key": "exhibitor_count", "label": "Exhibitor Count"},
    {"key": "sponsor_price_from", "label": "Sponsor Price From"},
    {"key": "sponsor_price_to", "label": "Sponsor Price To"},
    {"key": "past_editions", "label": "Past Editions"},
    {"key": "avg_deal_closed", "label": "Avg Deal Closed"},
    {"key": "networking_hours", "label": "Networking Hours"},
    {"key": "sponsorship_tiers", "label": "Sponsorship Tiers"},
    {"key": "exhibitors", "label": "Exhibitors"},
    {"key": "sponsorship_pack_url", "label": "Sponsorship Pack URL"},
    {"key": "card_1_heading", "label": "Card 1 Heading"},
    {"key": "card_1_footer", "label": "Card 1 Footer Note"},
    {"key": "card_2_heading", "label": "Card 2 Heading"},
    {"key": "card_2_footer", "label": "Card 2 Footer Note"},
    {"key": "card_3_heading", "label": "Card 3 Heading"},
    {"key": "card_3_footer", "label": "Card 3 Footer Note"},
    {"key": "average_rating", "label": "Average Rating"},
    {"key": "review_count", "label": "Review Count"},
    {"key": "card_1_stats", "label": "Card 1 Stats"},
    {"key": "card_2_stats", "label": "Card 2 Stats"},
    {"key": "card_3_stats", "label": "Card 3 Stats"},
    {"key": "collection_id", "label": "Collection ID"},
    {"key": "locale_id", "label": "Locale ID"},
    {"key": "created_on", "label": "Created On"},
    {"key": "updated_on", "label": "Updated On"},
    {"key": "published_on", "label": "Published On"},
)

# Internal sheet key → Webflow CSV column (for export / import round-trip)
_SHEET_KEY_TO_WEBFLOW: dict[str, str] = {
    "name": "Events",
    "slug": "Slug",
    "source_item_id": "Item ID",
    "meta_title": "Meta Title",
    "meta_description": "Meta Description",
    "event_dates_raw": "Event Dates",
    "location": "Event Location",
    "industry": "Event Industry",
    "format": "Event Format",
    "short_description": "Short Description",
    "organiser_name": "Organiser Name",
    "event_url": "Event Website",
    "ticket_url": "Ticket URL",
    "logo_url": "Logo",
    "audience_segment": "Audience Segment",
    "price_bracket": "Event Price Bracket",
    "registration_status": "Registration Status",
    "projected_attendees": "Projected Attendees",
    "ticket_price_entry": "Ticket Price / Entry",
    "who_should_attend": "Who should attend",
    "who_should_not_attend": "Who should not attend",
    "event_description": "Event Description",
    "confirmed_attendees": "Confirmed Attendees",
    "speaker_count": "Speaker Count",
    "speaker_detail": "Speaker Detail",
    "ticket_price_detail": "Ticket Price Detail",
    "exhibitor_count": "Exhibitor Count",
    "sponsor_price_from": "Sponsor Price From",
    "sponsor_price_to": "Sponsor Price To",
    "past_editions": "Past Editions",
    "avg_deal_closed": "Avg Deal Closed",
    "networking_hours": "Networking Hours",
    "sponsorship_tiers": "Sponsorship Tiers",
    "exhibitors": "Exhibitors",
    "sponsorship_pack_url": "Sponsorship Pack URL",
    "card_1_heading": "Card 1 Heading",
    "card_1_footer": "Card 1 Footer Note",
    "card_2_heading": "Card 2 Heading",
    "card_2_footer": "Card 2 Footer Note",
    "card_3_heading": "Card 3 Heading",
    "card_3_footer": "Card 3 Footer Note",
    "average_rating": "Average Rating",
    "review_count": "Review Count",
    "card_1_stats": "Card 1 Stats",
    "card_2_stats": "Card 2 Stats",
    "card_3_stats": "Card 3 Stats",
    "collection_id": "Collection ID",
    "locale_id": "Locale ID",
    "created_on": "Created On",
    "updated_on": "Updated On",
    "published_on": "Published On",
}

# Full Webflow export column order (53 columns — matches Pana Marketing CSV)
WEBFLOW_EXPORT_COLUMNS: tuple[str, ...] = (
    "Events",
    "Slug",
    "Collection ID",
    "Locale ID",
    "Item ID",
    "Archived",
    "Draft",
    "Created On",
    "Updated On",
    "Published On",
    "Event Dates",
    "Meta Title",
    "Meta Description",
    "Short Description",
    "Event Description",
    "Event Format",
    "Event Location",
    "Audience Segment",
    "Event Price Bracket",
    "Event Industry",
    "Ticket URL",
    "Organiser Name",
    "Event Website",
    "Logo",
    "Confirmed Attendees",
    "Projected Attendees",
    "Speaker Count",
    "Speaker Detail",
    "Ticket Price / Entry",
    "Ticket Price Detail",
    "Exhibitor Count",
    "Sponsor Price From",
    "Sponsor Price To",
    "Past Editions",
    "Avg Deal Closed",
    "Networking Hours",
    "Registration Status",
    "Sponsorship Tiers",
    "Exhibitors",
    "Sponsorship Pack URL",
    "Card 1 Heading",
    "Card 1 Footer Note",
    "Card 2 Heading",
    "Card 2 Footer Note",
    "Card 3 Heading",
    "Card 3 Footer Note",
    "Average Rating",
    "Review Count",
    "Card 1 Stats",
    "Card 2 Stats",
    "Card 3 Stats",
    "Who should attend",
    "Who should not attend",
)

_PAYLOAD_KEY_ALIASES = {
    "event_description": ("Event Description", "event_description"),
    "registration_status": ("Registration Status", "registration_status"),
    "projected_attendees": ("Projected Attendees",),
    "ticket_price_entry": ("Ticket Price / Entry",),
    "confirmed_attendees": ("Confirmed Attendees",),
    "speaker_count": ("Speaker Count",),
    "speaker_detail": ("Speaker Detail",),
    "ticket_price_detail": ("Ticket Price Detail",),
    "exhibitor_count": ("Exhibitor Count",),
    "sponsor_price_from": ("Sponsor Price From",),
    "sponsor_price_to": ("Sponsor Price To",),
    "past_editions": ("Past Editions",),
    "avg_deal_closed": ("Avg Deal Closed",),
    "networking_hours": ("Networking Hours",),
    "sponsorship_tiers": ("Sponsorship Tiers",),
    "exhibitors": ("Exhibitors",),
    "sponsorship_pack_url": ("Sponsorship Pack URL",),
    "card_1_heading": ("Card 1 Heading",),
    "card_1_footer": ("Card 1 Footer Note",),
    "card_2_heading": ("Card 2 Heading",),
    "card_2_footer": ("Card 2 Footer Note",),
    "card_3_heading": ("Card 3 Heading",),
    "card_3_footer": ("Card 3 Footer Note",),
    "average_rating": ("Average Rating",),
    "review_count": ("Review Count",),
    "card_1_stats": ("Card 1 Stats",),
    "card_2_stats": ("Card 2 Stats",),
    "card_3_stats": ("Card 3 Stats",),
    "who_should_attend": ("Who should attend",),
    "who_should_not_attend": ("Who should not attend",),
    "collection_id": ("Collection ID",),
    "locale_id": ("Locale ID",),
    "created_on": ("Created On",),
    "updated_on": ("Updated On",),
    "published_on": ("Published On",),
}

_PAYLOAD_INTERNAL_KEYS = frozenset({"enriched", "event_description", "registration_status"})
_EXTRA_COLUMN_PREFIX = "extra:"


def _known_webflow_labels() -> set[str]:
    labels = set(WEBFLOW_EXPORT_COLUMNS)
    labels.update(_SHEET_KEY_TO_WEBFLOW.values())
    for aliases in _PAYLOAD_KEY_ALIASES.values():
        labels.update(aliases)
    labels.update(PAYLOAD_FIELDS)
    return labels


def _extra_column_key(label: str) -> str:
    return f"{_EXTRA_COLUMN_PREFIX}{label}"


def _is_extra_column_key(key: str) -> bool:
    return (key or "").startswith(_EXTRA_COLUMN_PREFIX)


def _extra_column_label(key: str) -> str:
    return key[len(_EXTRA_COLUMN_PREFIX) :] if _is_extra_column_key(key) else key


def discover_extra_payload_columns(entries) -> list[dict[str, str]]:
    """Unknown payload keys (beyond the standard Webflow 53) become editable columns."""
    known = _known_webflow_labels()
    found: set[str] = set()
    for entry in entries:
        payload = entry.payload if isinstance(entry.payload, dict) else {}
        for key, value in payload.items():
            if key in _PAYLOAD_INTERNAL_KEYS or key in known:
                continue
            if isinstance(value, (dict, list)):
                continue
            found.add(str(key))
    return [
        {"key": _extra_column_key(label), "label": label}
        for label in sorted(found, key=lambda s: s.lower())
    ]


def sheet_column_defs(
    *,
    include_advanced: bool = False,
    extra_columns: list[dict[str, str]] | None = None,
) -> list[dict[str, str]]:
    cols = list(DEFAULT_SHEET_COLUMNS)
    if include_advanced:
        cols.extend(ADVANCED_SHEET_COLUMNS)
        if extra_columns:
            cols.extend(extra_columns)
    return cols


def _payload_get(payload: dict, *keys: str) -> str:
    for key in keys:
        val = payload.get(key)
        if val is not None and str(val).strip():
            return str(val).strip()
    return ""


def _status_to_archived_draft(status: str) -> tuple[str, str]:
    if status == EventDirectoryStatus.ARCHIVED:
        return "true", "false"
    if status == EventDirectoryStatus.DRAFT:
        return "false", "true"
    return "false", "false"


def entry_to_sheet_row(
    entry: EventDirectoryEntry,
    *,
    include_advanced: bool = False,
    extra_columns: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    payload = entry.payload if isinstance(entry.payload, dict) else {}
    row: dict[str, Any] = {
        "id": str(entry.id),
        "name": entry.name or "",
        "status": entry.status or EventDirectoryStatus.PUBLISHED,
        "url_health": entry.url_health or "",
        "event_dates_raw": entry.event_dates_raw or "",
        "location": entry.location or "",
        "industry": entry.industry or "",
        "format": entry.format or "",
        "short_description": entry.short_description or "",
        "organiser_name": entry.organiser_name or "",
        "event_url": entry.event_url or "",
        "ticket_url": entry.ticket_url or "",
        "logo_url": entry.logo_url or "",
        "audience_segment": entry.audience_segment or "",
        "price_bracket": entry.price_bracket or "",
        "registration_status": _payload_get(
            payload, "Registration Status", "registration_status"
        ),
        "projected_attendees": _payload_get(payload, "Projected Attendees"),
        "ticket_price_entry": _payload_get(payload, "Ticket Price / Entry"),
        "who_should_attend": _payload_get(payload, "Who should attend"),
        "who_should_not_attend": _payload_get(payload, "Who should not attend"),
    }
    if include_advanced:
        row["slug"] = entry.slug or ""
        row["source_item_id"] = entry.source_item_id or ""
        row["meta_title"] = entry.meta_title or ""
        row["meta_description"] = entry.meta_description or ""
        for col in ADVANCED_SHEET_COLUMNS:
            key = col["key"]
            if key in row:
                continue
            aliases = _PAYLOAD_KEY_ALIASES.get(key, ())
            if key == "event_description":
                row[key] = _payload_get(payload, "Event Description", "event_description")
            elif aliases:
                row[key] = _payload_get(payload, *aliases)
            else:
                row[key] = ""
        for col in extra_columns or []:
            label = col.get("label") or _extra_column_label(col["key"])
            row[col["key"]] = _payload_get(payload, label)
    return row


def entry_to_webflow_row(entry: EventDirectoryEntry) -> dict[str, str]:
    """Full Webflow export row (standard 53 columns + any extra payload fields)."""
    payload = entry.payload if isinstance(entry.payload, dict) else {}
    archived, draft = _status_to_archived_draft(entry.status)
    sheet = entry_to_sheet_row(entry, include_advanced=True)

    row = {col: "" for col in WEBFLOW_EXPORT_COLUMNS}
    row["Events"] = entry.name or ""
    row["Slug"] = entry.slug or ""
    row["Item ID"] = entry.source_item_id or ""
    row["Archived"] = archived
    row["Draft"] = draft
    row["Meta Title"] = entry.meta_title or ""
    row["Meta Description"] = entry.meta_description or ""
    row["Short Description"] = entry.short_description or ""
    row["Event Format"] = entry.format or ""
    row["Event Location"] = entry.location or ""
    row["Audience Segment"] = entry.audience_segment or ""
    row["Event Price Bracket"] = entry.price_bracket or ""
    row["Event Industry"] = entry.industry or ""
    row["Ticket URL"] = entry.ticket_url or ""
    row["Organiser Name"] = entry.organiser_name or ""
    row["Event Website"] = entry.event_url or ""
    row["Logo"] = entry.logo_url or ""
    row["Event Dates"] = entry.event_dates_raw or ""

    for key, webflow_col in _SHEET_KEY_TO_WEBFLOW.items():
        if webflow_col in row and key in sheet:
            row[webflow_col] = str(sheet.get(key) or "")

    for field in PAYLOAD_FIELDS:
        if field in row and field not in (
            "event_description",
            "registration_status",
        ):
            val = payload.get(field)
            if val is not None:
                row[field] = str(val)

    row["Collection ID"] = _payload_get(payload, "Collection ID")
    row["Locale ID"] = _payload_get(payload, "Locale ID")
    row["Created On"] = _payload_get(payload, "Created On")
    row["Updated On"] = _payload_get(payload, "Updated On")
    row["Published On"] = _payload_get(payload, "Published On")

    known = set(WEBFLOW_EXPORT_COLUMNS)
    for key, value in payload.items():
        if key in _PAYLOAD_INTERNAL_KEYS or key in known:
            continue
        if isinstance(value, (dict, list)) or value is None:
            continue
        row[str(key)] = str(value)

    return row


def sheet_row_to_webflow_row(
    row: dict[str, Any],
    *,
    existing: EventDirectoryEntry | None = None,
    default_status: str | None = None,
) -> dict[str, str]:
    """Convert UI sheet row to Webflow CSV dict for row_to_entry_fields."""
    raw_status = row.get("status")
    if raw_status is None or not str(raw_status).strip():
        if existing is not None and getattr(existing, "status", None):
            status = str(existing.status).strip().lower()
        else:
            status = (default_status or EventDirectoryStatus.PUBLISHED).strip().lower()
    else:
        status = str(raw_status).strip().lower()
    archived, draft = _status_to_archived_draft(status)

    webflow: dict[str, str] = {
        "Events": (row.get("name") or "").strip(),
        "Archived": archived,
        "Draft": draft,
        "Event Dates": (row.get("event_dates_raw") or "").strip(),
        "Event Location": (row.get("location") or "").strip(),
        "Event Industry": (row.get("industry") or "").strip(),
        "Event Format": (row.get("format") or "").strip(),
        "Short Description": (row.get("short_description") or "").strip(),
        "Organiser Name": (row.get("organiser_name") or "").strip(),
        "Event Website": (row.get("event_url") or "").strip(),
        "Ticket URL": (row.get("ticket_url") or "").strip(),
        "Logo": (row.get("logo_url") or "").strip(),
        "Audience Segment": (row.get("audience_segment") or "").strip(),
        "Event Price Bracket": (row.get("price_bracket") or "").strip(),
        "Registration Status": (row.get("registration_status") or "").strip(),
        "Projected Attendees": (row.get("projected_attendees") or "").strip(),
        "Ticket Price / Entry": (row.get("ticket_price_entry") or "").strip(),
        "Who should attend": (row.get("who_should_attend") or "").strip(),
        "Who should not attend": (row.get("who_should_not_attend") or "").strip(),
    }

    if existing:
        webflow["Slug"] = existing.slug or ""
        webflow["Item ID"] = existing.source_item_id or ""
        webflow["Meta Title"] = existing.meta_title or ""
        webflow["Meta Description"] = existing.meta_description or ""
        payload = existing.payload if isinstance(existing.payload, dict) else {}
        webflow["Collection ID"] = _payload_get(payload, "Collection ID")
        webflow["Locale ID"] = _payload_get(payload, "Locale ID")

    if "slug" in row and str(row.get("slug") or "").strip():
        webflow["Slug"] = str(row.get("slug") or "").strip()
    if "source_item_id" in row:
        webflow["Item ID"] = str(row.get("source_item_id") or "").strip()
    if "meta_title" in row:
        webflow["Meta Title"] = str(row.get("meta_title") or "").strip()
    if "meta_description" in row:
        webflow["Meta Description"] = str(row.get("meta_description") or "").strip()

    for key, webflow_col in _SHEET_KEY_TO_WEBFLOW.items():
        if key in row:
            webflow[webflow_col] = str(row.get(key) or "")

    for col in ADVANCED_SHEET_COLUMNS:
        key = col["key"]
        if key in row:
            webflow_col = _SHEET_KEY_TO_WEBFLOW.get(key, col["label"])
            webflow[webflow_col] = str(row.get(key) or "")

    for key, value in row.items():
        if _is_extra_column_key(key):
            webflow[_extra_column_label(key)] = str(value or "")

    return webflow


def _coerce_row_date(value):
    """Parse an explicit start_date/end_date cell (ISO or the sheet date formats)."""
    from datetime import date, datetime

    from apps.platform.services.date_parser import parse_event_dates

    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    start, _end, _raw = parse_event_dates(str(value).strip())
    return start


def sheet_row_to_entry_fields(
    row: dict[str, Any],
    *,
    existing: EventDirectoryEntry | None = None,
    default_status: str | None = None,
) -> dict[str, Any] | None:
    webflow = sheet_row_to_webflow_row(
        row, existing=existing, default_status=default_status
    )
    fields = row_to_entry_fields(webflow)
    if fields is None:
        return None
    if existing and isinstance(existing.payload, dict):
        merged_payload = dict(existing.payload)
        merged_payload.update(fields.get("payload") or {})
        fields["payload"] = merged_payload
    if "start_date" in row or "end_date" in row:
        for key in ("start_date", "end_date"):
            if key not in row:
                continue
            parsed = _coerce_row_date(row.get(key))
            if parsed or row.get(key) in (None, ""):
                fields[key] = parsed
    elif existing and not fields.get("start_date") and not fields.get("end_date"):
        # Re-saving a row whose date text does not parse must not wipe dates
        # already stored (AI drafts publish from the spreadsheet this way).
        if existing.start_date or existing.end_date:
            fields["start_date"] = existing.start_date
            fields["end_date"] = existing.end_date
            raw_dates = (row.get("event_dates_raw") or "").strip()
            if raw_dates:
                fields["_date_warning"] = "The date text did not parse, so the existing dates were kept."
    return fields


def _norm_filter_token(value: str) -> str:
    return "".join(ch for ch in (value or "").lower() if ch.isalnum())


def _choice_filter_q(field: str, value: str) -> Q:
    """Match stored labels or slugs (e.g. In-person / in-person / marketing-and-growth)."""
    import operator
    import re
    from functools import reduce

    raw = (value or "").strip()
    if not raw:
        return Q()

    candidates = {raw}
    slug = slugify(raw)
    if slug:
        candidates.add(slug)
    slug_and = slugify(raw.replace("&", " and "))
    if slug_and:
        candidates.add(slug_and)

    norm = _norm_filter_token(raw)
    format_aliases = {
        "inperson": ["In-person", "in-person", "in_person", "Physical / In-person"],
        "hybrid": ["Hybrid", "hybrid"],
        "virtual": ["Virtual", "virtual"],
    }
    for key, aliases in format_aliases.items():
        if norm == key:
            candidates.update(aliases)

    if norm in {"npd", "notpubliclydisclosed"}:
        candidates.update(["NPD", "not-publicly-disclosed", "Not Publicly Disclosed"])

    q = Q()
    for candidate in candidates:
        q |= Q(**{f"{field}__iexact": candidate})

    stop = {"and", "the", "for", "with", "from"}
    words = [
        w
        for w in re.split(r"[^a-z0-9]+", raw.lower())
        if len(w) >= 2 and w not in stop
    ]
    if len(words) >= 1:
        word_q = reduce(
            operator.and_,
            [Q(**{f"{field}__icontains": w}) for w in words],
        )
        q |= word_q
    return q


def _directory_queryset(
    *,
    search: str | None = None,
    status: str | None = None,
    format: str | None = None,
    industry: str | None = None,
    audience_segment: str | None = None,
    price_bracket: str | None = None,
    location: str | None = None,
):
    qs = EventDirectoryEntry.objects.all().order_by("name")
    if status and status != "all":
        if status == "unpublished":
            # Draft + archived — anything not live/published
            qs = qs.filter(
                status__in=[
                    EventDirectoryStatus.DRAFT,
                    EventDirectoryStatus.ARCHIVED,
                ]
            )
        else:
            qs = qs.filter(status=status)
    if search:
        qs = qs.filter(
            Q(name__icontains=search)
            | Q(location__icontains=search)
            | Q(industry__icontains=search)
            | Q(organiser_name__icontains=search)
        )
    if format:
        qs = qs.filter(_choice_filter_q("format", format))
    if industry:
        qs = qs.filter(_choice_filter_q("industry", industry))
    if audience_segment:
        qs = qs.filter(_choice_filter_q("audience_segment", audience_segment))
    if price_bracket:
        qs = qs.filter(_choice_filter_q("price_bracket", price_bracket))
    if location:
        qs = qs.filter(location__icontains=location.strip())
    return qs


def build_sheet_payload(
    *,
    search: str | None = None,
    status: str | None = None,
    format: str | None = None,
    industry: str | None = None,
    audience_segment: str | None = None,
    price_bracket: str | None = None,
    location: str | None = None,
    include_advanced: bool = True,
    page: int = 1,
    page_size: int = 50,
    count_only: bool = False,
    unpaginated: bool = False,
) -> dict[str, Any]:
    """Build spreadsheet payload with optional pagination.

    Defaults to page_size=50 so the grid stays fast as the directory grows.
    Pass unpaginated=True for CSV/XLSX export (capped).
    """
    qs = _directory_queryset(
        search=search,
        status=status,
        format=format,
        industry=industry,
        audience_segment=audience_segment,
        price_bracket=price_bracket,
        location=location,
    )
    total = qs.count()

    if count_only:
        return {"count": total, "rows": [], "columns": [], "extra_columns": []}

    if unpaginated:
        # Export / bulk paths — hard cap to avoid accidental full dumps.
        page = 1
        page_size = min(max(total, 1), 5000)
    else:
        page = max(1, int(page or 1))
        page_size = max(1, min(int(page_size or 50), 200))

    total_pages = max(1, (total + page_size - 1) // page_size) if total else 1
    if page > total_pages:
        page = total_pages

    offset = (page - 1) * page_size
    entries = list(qs[offset : offset + page_size])
    # Discover extras from the current page only (keeps large directories fast).
    extra_columns = discover_extra_payload_columns(entries)
    columns = sheet_column_defs(include_advanced=True, extra_columns=extra_columns)
    rows = [
        entry_to_sheet_row(e, include_advanced=True, extra_columns=extra_columns)
        for e in entries
    ]
    return {
        "columns": columns,
        "rows": rows,
        "count": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "extra_columns": extra_columns,
    }


def export_csv_bytes(*, full_webflow: bool = False) -> bytes:
    entries = list(EventDirectoryEntry.objects.all().order_by("name"))
    buffer = io.StringIO()
    if full_webflow:
        fieldnames = list(WEBFLOW_EXPORT_COLUMNS)
        for label in (c["label"] for c in discover_extra_payload_columns(entries)):
            if label not in fieldnames:
                fieldnames.append(label)
        # Entry names and descriptions come from AI discovery and curation,
        # so they are not ours to trust as inert text (CSV injection).
        writer = SafeCsvWriter(
            csv.DictWriter(buffer, fieldnames=fieldnames, extrasaction="ignore")
        )
        writer.writeheader()
        for entry in entries:
            writer.writerow(entry_to_webflow_row(entry))
    else:
        extra_columns = discover_extra_payload_columns(entries)
        columns = sheet_column_defs(include_advanced=True, extra_columns=extra_columns)
        fieldnames = ["id"] + [c["key"] for c in columns]
        # Entry names and descriptions come from AI discovery and curation,
        # so they are not ours to trust as inert text (CSV injection).
        writer = SafeCsvWriter(
            csv.DictWriter(buffer, fieldnames=fieldnames, extrasaction="ignore")
        )
        writer.writeheader()
        for entry in entries:
            row = entry_to_sheet_row(
                entry, include_advanced=True, extra_columns=extra_columns
            )
            row["id"] = str(entry.id)
            writer.writerow(row)
    return buffer.getvalue().encode("utf-8-sig")


def _bulk_row_error(index: int, field: str, message: str, *, action: str) -> dict:
    return {"index": index, "field": field, "message": message, "action": action}


def _duplicate_directory_field(
    fields: dict,
    *,
    exclude_id=None,
    check_name: bool = True,
    check_url: bool = True,
) -> tuple[str, str] | None:
    """Return (field, message) for a blocking duplicate. Archived rows are ignored."""
    from apps.events.services.discovery_verify import normalize_event_url

    name = (fields.get("name") or "").strip()
    url = (fields.get("event_url") or "").strip()
    qs = EventDirectoryEntry.objects.exclude(status=EventDirectoryStatus.ARCHIVED)
    if exclude_id:
        qs = qs.exclude(id=exclude_id)
    if check_name and name:
        from django.utils.text import slugify

        slug = (fields.get("slug") or slugify(name) or "")[:255]
        if slug and qs.filter(slug=slug).exists():
            return "name", "An event with this name already exists."
    if check_url and url:
        norm = normalize_event_url(url)
        start = fields.get("start_date")
        year = getattr(start, "year", None)
        if norm:
            for other in qs.exclude(event_url="").only("id", "event_url", "start_date"):
                if normalize_event_url(other.event_url) != norm:
                    continue
                same_year = year and other.start_date and other.start_date.year == year
                same_day = start and other.start_date and other.start_date == start
                if same_day or same_year:
                    return "event_url", "An event with this URL already exists."
    return None


def _url_duplicate_warning(fields: dict, *, exclude_id=None) -> str:
    from apps.events.services.discovery_verify import normalize_event_url

    url = (fields.get("event_url") or "").strip()
    norm = normalize_event_url(url)
    if not norm:
        return ""
    qs = EventDirectoryEntry.objects.exclude(status=EventDirectoryStatus.ARCHIVED)
    if exclude_id:
        qs = qs.exclude(id=exclude_id)
    for other in qs.exclude(event_url="").only("id", "name", "event_url"):
        if normalize_event_url(other.event_url) == norm:
            return f"Another event uses this URL ({other.name})."
    return ""


def run_bulk_sync(
    *,
    user,
    creates: list[dict] | None = None,
    updates: list[dict] | None = None,
    delete_ids: list[str] | None = None,
) -> dict[str, Any]:
    from django.db import IntegrityError

    from apps.platform.services.directory_embeddings import (
        clear_embeddings_for_ids,
        skip_embedding_sync,
        sync_embeddings_for_ids,
    )

    stats: dict[str, Any] = {
        "created": 0,
        "updated": 0,
        "archived": 0,
        "errors": 0,
        "created_ids": [],
        "updated_ids": [],
        "row_errors": [],
        "row_warnings": [],
    }
    touched_ids: list = []

    def _fail(index: int, field: str, message: str, *, action: str) -> None:
        stats["errors"] += 1
        stats["row_errors"].append(
            _bulk_row_error(index, field, message, action=action)
        )

    from django.db import transaction
    from django.utils import timezone

    from apps.platform.models.event_directory import DirectoryReviewStatus

    def _warn(index: int, field: str, message: str, *, action: str) -> None:
        stats["row_warnings"].append(
            {"index": index, "field": field, "message": message, "action": action}
        )

    with skip_embedding_sync():
        for index, row in enumerate(creates or []):
            try:
                with transaction.atomic():
                    fields = sheet_row_to_entry_fields(
                        row, default_status=EventDirectoryStatus.DRAFT
                    )
                    if not fields:
                        _fail(index, "name", "Event name is required.", action="create")
                        continue
                    conflict = _duplicate_directory_field(fields)
                    if conflict:
                        _fail(index, conflict[0], conflict[1], action="create")
                        continue
                    warning = _url_duplicate_warning(fields)
                    if warning:
                        _warn(index, "event_url", warning, action="create")
                    fields.pop("_date_warning", None)
                    created = EventDirectoryEntry.objects.create(
                        **fields,
                        created_by=user,
                        updated_by=user,
                    )
                    touched_ids.append(created.id)
                    stats["created"] += 1
                    stats["created_ids"].append(str(created.id))
            except IntegrityError:
                _fail(
                    index,
                    "name",
                    "An event with this name already exists.",
                    action="create",
                )
            except Exception:
                _fail(index, "row", "Could not create this row.", action="create")

        for index, row in enumerate(updates or []):
            entry_id = row.get("id")
            if not entry_id:
                _fail(index, "id", "Event id is required.", action="update")
                continue
            try:
                with transaction.atomic():
                    existing = EventDirectoryEntry.objects.filter(id=entry_id).first()
                    if not existing:
                        _fail(index, "id", "Event not found.", action="update")
                        continue
                    fields = sheet_row_to_entry_fields(
                        row,
                        existing=existing,
                        default_status=EventDirectoryStatus.DRAFT,
                    )
                    if not fields:
                        _fail(index, "name", "Event name is required.", action="update")
                        continue
                    date_warning = fields.pop("_date_warning", "")
                    if date_warning:
                        _warn(index, "event_dates_raw", date_warning, action="update")
                    name_changed = "name" in row and (row.get("name") or "").strip() != (existing.name or "")
                    url_changed = "event_url" in row and (row.get("event_url") or "").strip() != (existing.event_url or "")
                    conflict = _duplicate_directory_field(
                        fields,
                        exclude_id=existing.id,
                        check_name=name_changed,
                        check_url=url_changed,
                    )
                    if conflict:
                        _fail(index, conflict[0], conflict[1], action="update")
                        continue
                    if url_changed:
                        warning = _url_duplicate_warning(fields, exclude_id=existing.id)
                        if warning:
                            _warn(index, "event_url", warning, action="update")
                    publishing_pending = (
                        fields.get("status") == EventDirectoryStatus.PUBLISHED
                        and existing.review_status == DirectoryReviewStatus.PENDING
                    )
                    for key, value in fields.items():
                        setattr(existing, key, value)
                    if publishing_pending:
                        existing.review_status = DirectoryReviewStatus.APPROVED
                        existing.reviewed_by = user
                        existing.reviewed_at = timezone.now()
                    existing.updated_by = user
                    existing.save()
                    touched_ids.append(existing.id)
                    stats["updated"] += 1
                    stats["updated_ids"].append(str(existing.id))
            except IntegrityError:
                _fail(
                    index,
                    "name",
                    "An event with this name already exists.",
                    action="update",
                )
            except Exception:
                _fail(index, "row", "Could not update this row.", action="update")

        if delete_ids:
            count = EventDirectoryEntry.objects.filter(id__in=delete_ids).update(
                status=EventDirectoryStatus.ARCHIVED,
                updated_by=user,
            )
            stats["archived"] = count
            clear_embeddings_for_ids(delete_ids)

    # Spreadsheet save skips post_save; embed newly published rows before we return.
    sync_embeddings_for_ids(touched_ids)
    return stats
