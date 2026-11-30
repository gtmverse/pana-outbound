"""Optional AI enrichment for event directory CSV rows."""

from __future__ import annotations

import json
import os
from typing import Any

ENRICHMENT_SCHEMA = {
    "start_date": "ISO date YYYY-MM-DD or null",
    "end_date": "ISO date YYYY-MM-DD or null",
    "date_confidence": "high|medium|low",
    "city": "string or null",
    "country": "string or null",
    "region": "string or null",
    "expected_attendance_min": "integer or null",
    "expected_attendance_max": "integer or null",
    "ticket_price_usd": "number or null",
    "sponsor_price_from_usd": "number or null",
    "estimated_booth_budget_usd": "number or null",
    "deal_size_min_usd": "number or null",
    "deal_size_max_usd": "number or null",
    "format_normalized": "in-person|virtual|hybrid or null",
    "industry_normalized": "short slug string or null",
}


def _needs_enrichment(fields: dict[str, Any]) -> bool:
    if not fields.get("start_date"):
        return True
    payload = fields.get("payload") or {}
    if payload.get("enriched"):
        return False
    messy_cols = (
        "Event Dates",
        "Ticket Price / Entry",
        "Projected Attendees",
        "Avg Deal Closed",
    )
    return any(payload.get(col) for col in messy_cols)


def enrich_row_with_openai(
    row: dict[str, str],
    fields: dict[str, Any],
) -> dict[str, Any] | None:
    """Extract structured fields from a CSV row using OpenAI. Returns enriched dict or None."""
    api_key = (os.environ.get("OPENAI_API_KEY") or "").strip()
    if not api_key:
        return None

    try:
        from openai import OpenAI

        client = OpenAI(api_key=api_key)
        compact_row = {k: (v or "")[:2000] for k, v in row.items() if v}
        prompt = f"""You normalize curated event directory CSV data into structured JSON.

Input row (column → value):
{json.dumps(compact_row, ensure_ascii=False)}

Already parsed:
- name: {fields.get("name")}
- start_date: {fields.get("start_date")}
- end_date: {fields.get("end_date")}
- location: {fields.get("location")}

Return ONLY a JSON object with these keys (use null when unknown):
{json.dumps(ENRICHMENT_SCHEMA, indent=2)}

Rules:
- Parse dates from strings like "Sep 16, 2026 - Sept 18, 2026", "Sep 16-18, 2026", or "November 2026 (NPD)" — use null if truly unknown
- Parse "13k" attendance as 13000
- Parse currency ranges; booth budget ≈ mid-tier sponsor or ticket × 10 when unclear
- format_normalized from Event Format column
- industry_normalized: lowercase slug from Event Industry
"""

        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            temperature=0,
        )
        try:
            from apps.billing.services.credits.providers import record_llm_usage

            record_llm_usage(
                provider="openai",
                usage=getattr(response, "usage", None),
                model="gpt-4o-mini",
            )
        except Exception:
            pass
        text = (response.choices[0].message.content or "").strip()
        if text.startswith("```"):
            text = text.split("```")[1].replace("json", "").strip()
        data = json.loads(text)
        if not isinstance(data, dict):
            return None
        return {k: data.get(k) for k in ENRICHMENT_SCHEMA}
    except Exception:
        return None


AI_BATCH_SIZE = 12


def row_needs_enrichment(fields: dict[str, Any], mode: str = "gaps_only") -> bool:
    if mode == "all":
        return True
    return _needs_enrichment(fields)


def enrich_rows_batch_with_openai(
    items: list[tuple[dict[str, str], dict[str, Any]]],
) -> list[dict[str, Any] | None]:
    """Enrich up to AI_BATCH_SIZE CSV rows in one OpenAI call."""
    if not items:
        return []
    api_key = (os.environ.get("OPENAI_API_KEY") or "").strip()
    if not api_key:
        return [None] * len(items)

    try:
        from openai import OpenAI

        client = OpenAI(api_key=api_key)
        payload = []
        for i, (row, fields) in enumerate(items):
            compact_row = {k: (v or "")[:1200] for k, v in row.items() if v}
            payload.append(
                {
                    "index": i,
                    "name": fields.get("name"),
                    "start_date": str(fields.get("start_date") or ""),
                    "end_date": str(fields.get("end_date") or ""),
                    "location": fields.get("location"),
                    "columns": compact_row,
                }
            )

        prompt = f"""Normalize these curated event CSV rows into structured JSON.

Input rows:
{json.dumps(payload, ensure_ascii=False)}

Return ONLY a JSON array with one object per input row (same order, same length).
Each object uses these keys (null when unknown):
{json.dumps(ENRICHMENT_SCHEMA, indent=2)}

Rules:
- Parse dates like "Sep 16, 2026 - Sept 18, 2026" or "Sep 16-18, 2026"; null if truly unknown
- Parse "13k" as 13000; currency ranges to numbers
- format_normalized from Event Format; industry_normalized as slug
"""

        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            temperature=0,
        )
        try:
            from apps.billing.services.credits.providers import record_llm_usage

            record_llm_usage(
                provider="openai",
                usage=getattr(response, "usage", None),
                model="gpt-4o-mini",
            )
        except Exception:
            pass
        text = (response.choices[0].message.content or "").strip()
        if text.startswith("```"):
            text = text.split("```")[1].replace("json", "").strip()
        data = json.loads(text)
        if not isinstance(data, list):
            return [None] * len(items)
        results: list[dict[str, Any] | None] = []
        for i in range(len(items)):
            item = data[i] if i < len(data) and isinstance(data[i], dict) else None
            if item is None:
                results.append(None)
            else:
                results.append({k: item.get(k) for k in ENRICHMENT_SCHEMA})
        return results
    except Exception:
        return [None] * len(items)


def maybe_enrich_entry_fields(
    row: dict[str, str],
    fields: dict[str, Any],
    *,
    use_ai: bool = False,
    mode: str = "gaps_only",
) -> tuple[dict[str, Any], bool]:
    """
    Optionally enrich entry fields with AI.
    Returns (fields, used_ai).
    mode: gaps_only | all
    """
    if not use_ai:
        return fields, False
    if mode == "gaps_only" and not _needs_enrichment(fields):
        return fields, False

    enriched = enrich_row_with_openai(row, fields)
    if not enriched:
        return fields, False

    from apps.platform.services.directory_mapping import apply_enriched_to_entry_fields

    return apply_enriched_to_entry_fields(fields, enriched), True
