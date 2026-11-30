"""CSV parsing and import for the global event directory."""

from __future__ import annotations

import csv
import io
from typing import Any

from django.utils.text import slugify

from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryImportBatch,
    EventDirectoryStatus,
)
from apps.platform.services.date_parser import parse_event_dates

PREVIEW_SAMPLE_ROWS = 3

# Webflow export column names → internal keys
WEBFLOW_COLUMN_MAP = {
    "Events": "name",
    "Slug": "slug",
    "Item ID": "source_item_id",
    "Archived": "archived",
    "Draft": "draft",
    "Meta Title": "meta_title",
    "Meta Description": "meta_description",
    "Short Description": "short_description",
    "Event Description": "event_description",
    "Event Format": "format",
    "Event Location": "location",
    "Audience Segment": "audience_segment",
    "Event Price Bracket": "price_bracket",
    "Event Industry": "industry",
    "Ticket URL": "ticket_url",
    "Organiser Name": "organiser_name",
    "Event Website": "event_url",
    "Logo": "logo_url",
    "Event Dates": "event_dates",
    "Registration Status": "registration_status",
}

PAYLOAD_FIELDS = [
    "Collection ID",
    "Locale ID",
    "Created On",
    "Updated On",
    "Published On",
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
    "event_description",
    "registration_status",
]

# Document how directory columns map to workspace Event fields (for UI + Discover sync).
DIRECTORY_TO_EVENT_FIELD_MAP = {
    "name": "name",
    "short_description": "description",
    "payload.event_description": "description",
    "start_date": "start_date",
    "end_date": "end_date",
    "location": "city / venue_name",
    "payload.enriched.city": "city",
    "payload.enriched.country": "country",
    "logo_url": "cover_image",
    "event_url": "custom_fields_data.event_url",
    "ticket_url": "custom_fields_data.ticket_url",
    "organiser_name": "custom_fields_data.organiser_name",
    "format": "custom_fields_data.event_format",
    "industry": "custom_fields_data.event_industry",
    "audience_segment": "custom_fields_data.audience_segment",
    "price_bracket": "custom_fields_data.price_bracket",
    "payload.Projected Attendees": "expected_leads",
    "payload.Ticket Price / Entry": "allocated_budget",
    "payload.Sponsor Price From": "allocated_budget",
    "payload.enriched.estimated_booth_budget_usd": "allocated_budget",
}


def parse_csv_upload(file) -> tuple[list[dict], list[str]]:
    raw_data = file.read()
    try:
        data_set = raw_data.decode("utf-8-sig")
    except UnicodeDecodeError:
        data_set = raw_data.decode("latin-1")

    reader = csv.DictReader(io.StringIO(data_set))
    rows = list(reader)
    headers = list(rows[0].keys()) if rows else []
    return rows, headers


def parse_xlsx_upload(file) -> tuple[list[dict], list[str]]:
    from openpyxl import load_workbook

    wb = load_workbook(file, read_only=True, data_only=True)
    ws = wb.active
    row_iter = ws.iter_rows(values_only=True)
    header_row = next(row_iter, None)
    if not header_row:
        return [], []
    headers = [str(h or "").strip() for h in header_row]
    rows: list[dict] = []
    for values in row_iter:
        row = {}
        for i, header in enumerate(headers):
            if not header:
                continue
            cell = values[i] if i < len(values) else None
            row[header] = "" if cell is None else str(cell).strip()
        if any(v for v in row.values()):
            rows.append(row)
    wb.close()
    return rows, headers


def parse_upload(file) -> tuple[list[dict], list[str]]:
    name = (getattr(file, "name", "") or "").lower()
    if name.endswith(".xlsx"):
        return parse_xlsx_upload(file)
    return parse_csv_upload(file)


def infer_upsert_by(rows: list[dict]) -> str:
    for row in rows[:20]:
        item_id = (row.get("Item ID") or "").strip()
        if item_id:
            return "source_item_id"
    return "slug"


def _truthy(value: str) -> bool:
    return (value or "").strip().lower() in ("true", "1", "yes")


def _resolve_status(row: dict, mapped: dict) -> str:
    if _truthy(mapped.get("archived", "")):
        return EventDirectoryStatus.ARCHIVED
    if _truthy(mapped.get("draft", "")):
        return EventDirectoryStatus.DRAFT
    return EventDirectoryStatus.PUBLISHED


def _normalize_slug(raw_slug: str, name: str) -> str:
    slug = (raw_slug or "").strip()
    if not slug:
        slug = slugify(name)[:255]
    return slug[:255]


def _normalize_price_bracket(value: str) -> str:
    cleaned = (value or "").strip()
    if cleaned.lower() in ("npd", "n.p.d."):
        return "not-publicly-disclosed"
    return cleaned


def _is_sheet_export_row(row: dict) -> bool:
    """Portal CSV export uses snake_case keys (name/status/…), not Webflow labels."""
    return "name" in row and "Events" not in row


def _is_sheet_export_headers(headers: list[str]) -> bool:
    return "name" in headers and "Events" not in headers


def row_to_entry_fields(row: dict) -> dict[str, Any] | None:
    # Portal "CSV" / spreadsheet export round-trip
    if _is_sheet_export_row(row):
        from apps.platform.services.sheet_sync import sheet_row_to_entry_fields

        return sheet_row_to_entry_fields(row)

    mapped: dict[str, str] = {}
    for csv_col, key in WEBFLOW_COLUMN_MAP.items():
        if csv_col in row and row[csv_col] is not None:
            mapped[key] = (row[csv_col] or "").strip()

    name = mapped.get("name", "").strip()
    if not name:
        return None

    slug = _normalize_slug(mapped.get("slug", ""), name)
    start_date, end_date, dates_raw = parse_event_dates(mapped.get("event_dates", ""))

    payload: dict[str, Any] = {}
    for field in PAYLOAD_FIELDS:
        if field in mapped:
            payload[field] = mapped[field]
        elif field in row and row[field]:
            payload[field] = (row[field] or "").strip()

    for col, val in row.items():
        if col not in WEBFLOW_COLUMN_MAP and col not in payload and val:
            payload[col] = val

    fields = {
        "slug": slug,
        "name": name[:512],
        "status": _resolve_status(row, mapped),
        "start_date": start_date,
        "end_date": end_date,
        "event_dates_raw": dates_raw or mapped.get("event_dates", "")[:255],
        "location": mapped.get("location", "")[:255],
        "format": mapped.get("format", "")[:64],
        "industry": mapped.get("industry", "")[:128],
        "audience_segment": mapped.get("audience_segment", "")[:128],
        "price_bracket": _normalize_price_bracket(mapped.get("price_bracket", ""))[:64],
        "short_description": mapped.get("short_description", ""),
        "meta_title": mapped.get("meta_title", "")[:512],
        "meta_description": mapped.get("meta_description", ""),
        "event_url": mapped.get("event_url", "")[:1000],
        "ticket_url": mapped.get("ticket_url", "")[:1000],
        "organiser_name": mapped.get("organiser_name", "")[:255],
        "logo_url": mapped.get("logo_url", "")[:1000],
        "source_item_id": mapped.get("source_item_id", "")[:64],
        "payload": payload,
    }
    from apps.platform.services.directory_taxonomy import apply_directory_taxonomy

    return apply_directory_taxonomy(fields)


def build_preview_payload(rows: list[dict], headers: list[str]) -> dict:
    from apps.platform.services.sheet_sync import _SHEET_KEY_TO_WEBFLOW

    indexed_columns = []
    payload_columns = []
    unmapped_columns = []
    sheet_mode = _is_sheet_export_headers(headers)
    for h in headers:
        if h in WEBFLOW_COLUMN_MAP:
            indexed_columns.append({"csv_column": h, "target": WEBFLOW_COLUMN_MAP[h]})
        elif sheet_mode and (h in _SHEET_KEY_TO_WEBFLOW or h in ("id", "status")):
            indexed_columns.append({"csv_column": h, "target": h})
        elif h in PAYLOAD_FIELDS:
            payload_columns.append({"csv_column": h, "target": "payload"})
        else:
            unmapped_columns.append(h)

    samples = []
    for row in rows[:PREVIEW_SAMPLE_ROWS]:
        fields = row_to_entry_fields(row)
        if fields:
            enriched = (fields.get("payload") or {}).get("enriched") or {}
            samples.append(
                {
                    "name": fields["name"],
                    "slug": fields["slug"],
                    "status": fields["status"],
                    "start_date": fields["start_date"].isoformat() if fields["start_date"] else None,
                    "end_date": fields["end_date"].isoformat() if fields["end_date"] else None,
                    "location": fields["location"],
                    "industry": fields["industry"],
                    "allocated_budget_hint": enriched.get("estimated_booth_budget_usd"),
                    "expected_attendance_hint": enriched.get("expected_attendance_max"),
                }
            )

    return {
        "headers": headers,
        "total_rows": len(rows),
        "sample_rows": samples,
        "format": "sheet_export" if sheet_mode else "webflow",
        "recognized_columns": [
            h
            for h in headers
            if h in WEBFLOW_COLUMN_MAP
            or (sheet_mode and (h in _SHEET_KEY_TO_WEBFLOW or h in ("id", "status")))
        ],
        "column_map": WEBFLOW_COLUMN_MAP,
        "indexed_columns": indexed_columns,
        "payload_columns": payload_columns,
        # Unknown headers are still imported into payload (future CMS columns OK).
        "unmapped_columns": unmapped_columns,
        "extra_columns": unmapped_columns,
        "event_field_correlation": DIRECTORY_TO_EVENT_FIELD_MAP,
    }


def _initial_stats(total_rows: int = 0) -> dict:
    return {
        "created": 0,
        "updated": 0,
        "skipped": 0,
        "errors": 0,
        "ai_enriched": 0,
        "processed": 0,
        "total_rows": total_rows,
        "phase": "parsing",
        "error_details": [],
    }


def _save_batch_progress(batch: EventDirectoryImportBatch, stats: dict) -> None:
    batch.stats = stats
    batch.save(update_fields=["stats"])


def _apply_ai_enrichment_batched(
    rows: list[dict],
    parsed: list[tuple[int, dict, dict[str, Any] | None]],
    *,
    ai_mode: str,
    on_progress=None,
) -> tuple[list[tuple[int, dict, dict[str, Any]]], int]:
    """Run batched OpenAI enrichment; returns (enriched rows, ai_count)."""
    from apps.platform.services.directory_ai_enrichment import (
        enrich_rows_batch_with_openai,
        row_needs_enrichment,
    )
    from apps.platform.services.directory_mapping import apply_enriched_to_entry_fields

    ai_count = 0
    pending: list[tuple[int, dict, dict[str, Any]]] = []
    result: list[tuple[int, dict, dict[str, Any]]] = []

    for idx, row, fields in parsed:
        if fields is None:
            continue
        if row_needs_enrichment(fields, ai_mode):
            pending.append((idx, row, fields))
        else:
            result.append((idx, row, fields))

    batch_size = 12
    total_batches = max(1, (len(pending) + batch_size - 1) // batch_size)
    for batch_num, start in enumerate(range(0, len(pending), batch_size), start=1):
        chunk = pending[start : start + batch_size]
        enrichments = enrich_rows_batch_with_openai(
            [(row, fields) for _, row, fields in chunk],
        )
        for (idx, row, fields), enriched in zip(chunk, enrichments):
            if enriched:
                fields = apply_enriched_to_entry_fields(fields, enriched)
                ai_count += 1
            result.append((idx, row, fields))
        if on_progress:
            on_progress(
                ai_batches_done=batch_num,
                ai_batches_total=total_batches,
                ai_enriched=ai_count,
            )

    result.sort(key=lambda item: item[0])
    return result, ai_count


def run_directory_import(
    rows: list[dict],
    *,
    user,
    filename: str = "",
    upsert_by: str = "slug",
    use_ai_enrichment: bool = False,
    ai_mode: str = "gaps_only",
    batch: EventDirectoryImportBatch | None = None,
) -> dict:
    stats = _initial_stats(len(rows))

    if batch is None:
        batch = EventDirectoryImportBatch.objects.create(
            uploaded_by=user,
            filename=filename[:512],
            stats=stats,
            status=EventDirectoryImportBatch.ImportStatus.RUNNING,
        )
    else:
        batch.filename = filename[:512] or batch.filename
        batch.status = EventDirectoryImportBatch.ImportStatus.RUNNING
        stats = {**_initial_stats(len(rows)), **(batch.stats or {})}
        stats["total_rows"] = len(rows)
        batch.stats = stats
        batch.save(update_fields=["filename", "status", "stats"])

    parsed: list[tuple[int, dict, dict[str, Any] | None]] = []
    for idx, row in enumerate(rows, start=1):
        try:
            parsed.append((idx, row, row_to_entry_fields(row)))
        except Exception as exc:
            stats["errors"] += 1
            stats["skipped"] += 1
            if len(stats["error_details"]) < 20:
                stats["error_details"].append({"row": idx, "error": str(exc)})

    stats["phase"] = "ai_enrichment" if use_ai_enrichment else "importing"
    _save_batch_progress(batch, stats)

    skipped_empty = sum(1 for _, _, fields in parsed if fields is None)
    stats["skipped"] += skipped_empty

    if use_ai_enrichment:
        def _ai_progress(**kwargs):
            stats["ai_batches_done"] = kwargs.get("ai_batches_done", 0)
            stats["ai_batches_total"] = kwargs.get("ai_batches_total", 0)
            stats["ai_enriched"] = kwargs.get("ai_enriched", 0)
            total_batches = stats["ai_batches_total"] or 1
            done = stats["ai_batches_done"]
            stats["processed"] = int(
                (done / total_batches) * (stats.get("total_rows") or 0) * 0.7
            )
            _save_batch_progress(batch, stats)

        to_import, ai_count = _apply_ai_enrichment_batched(
            rows,
            parsed,
            ai_mode=ai_mode,
            on_progress=_ai_progress,
        )
        stats["ai_enriched"] = ai_count
    else:
        to_import = [
            (idx, row, fields)
            for idx, row, fields in parsed
            if fields is not None
        ]

    stats["phase"] = "importing"
    ai_base = stats.get("processed", 0)
    _save_batch_progress(batch, stats)

    from apps.platform.services.directory_embeddings import (
        enqueue_embed_missing_published,
        skip_embedding_sync,
    )

    with skip_embedding_sync():
        for import_idx, (idx, row, fields) in enumerate(to_import, start=1):
            try:
                if fields is None:
                    stats["skipped"] += 1
                    continue

                import uuid as uuid_mod

                row_id = (row.get("id") or "").strip()
                existing = None
                if row_id:
                    try:
                        existing = EventDirectoryEntry.objects.filter(
                            id=uuid_mod.UUID(row_id)
                        ).first()
                    except (ValueError, TypeError, AttributeError):
                        existing = None

                if existing is None:
                    lookup = {}
                    if upsert_by == "source_item_id" and fields.get("source_item_id"):
                        lookup["source_item_id"] = fields["source_item_id"]
                    else:
                        lookup["slug"] = fields["slug"]
                    existing = EventDirectoryEntry.objects.filter(**lookup).first()

                if existing:
                    for key, value in fields.items():
                        setattr(existing, key, value)
                    existing.import_batch = batch
                    existing.updated_by = user
                    existing.save()
                    stats["updated"] += 1
                else:
                    create_kwargs = dict(fields)
                    if row_id:
                        try:
                            create_kwargs["id"] = uuid_mod.UUID(row_id)
                        except (ValueError, TypeError, AttributeError):
                            pass
                    EventDirectoryEntry.objects.create(
                        **create_kwargs,
                        import_batch=batch,
                        created_by=user,
                        updated_by=user,
                    )
                    stats["created"] += 1
            except Exception as exc:
                stats["errors"] += 1
                if len(stats["error_details"]) < 20:
                    stats["error_details"].append({"row": idx, "error": str(exc)})
            finally:
                remaining = max((stats.get("total_rows") or 0) - ai_base, 0)
                stats["processed"] = min(
                    stats.get("total_rows") or 0,
                    ai_base
                    + int((import_idx / max(len(to_import), 1)) * remaining),
                )
                if stats["processed"] % 10 == 0 or import_idx == len(to_import):
                    _save_batch_progress(batch, stats)

    stats["phase"] = "completed"
    batch.stats = stats
    batch.status = EventDirectoryImportBatch.ImportStatus.COMPLETED
    batch.save(update_fields=["stats", "status"])
    enqueue_embed_missing_published()

    return {"batch_id": str(batch.id), **stats}
