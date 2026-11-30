"""LLM + heuristic extraction of event-site entities from page text."""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

from apps.platform.services.site_intelligence.heuristics import (
    extract_people_from_lineup_text,
    prefer_profile_dense_slices,
)
from apps.platform.services.site_intelligence.language import normalize_lang_code

logger = logging.getLogger(__name__)

LLM_MAX_CHARS = 10000
LLM_MAX_CHUNKS = 6
DEFAULT_MODEL = "gpt-4o-mini"

VALID_ENTITY_TYPES = frozenset(
    {"speaker", "sponsor", "exhibitor", "attendee", "other"}
)


def _openai_client():
    api_key = (
        os.environ.get("OPENAI_API_KEY")
        or getattr(
            __import__("django.conf", fromlist=["settings"]).settings,
            "OPENAI_API_KEY",
            "",
        )
        or ""
    ).strip()
    if not api_key:
        return None
    try:
        from openai import OpenAI

        return OpenAI(api_key=api_key)
    except Exception as exc:
        logger.warning("OpenAI client init failed: %s", exc)
        return None


def _wanted_types(
    page_type: str,
    *,
    extract_speakers: bool,
    extract_sponsors: bool,
    extract_exhibitors: bool,
    extract_attendees: bool,
    extract_other: bool,
) -> list[str]:
    wanted: list[str] = []
    open_pages = ("home", "other", "unknown")

    if extract_speakers and page_type in ("speakers", "agenda", *open_pages):
        wanted.append("speaker")
    if extract_sponsors and page_type in ("sponsors", *open_pages):
        wanted.append("sponsor")
    if extract_exhibitors and page_type in ("exhibitors", *open_pages):
        wanted.append("exhibitor")
    if extract_attendees and page_type in ("attendees", *open_pages):
        wanted.append("attendee")
    if extract_other and page_type in ("other", "unknown", "home"):
        wanted.append("other")

    if page_type == "speakers" and extract_speakers:
        wanted = ["speaker"]
    elif page_type == "sponsors" and extract_sponsors:
        wanted = ["sponsor"]
    elif page_type == "exhibitors" and extract_exhibitors:
        wanted = ["exhibitor"]
    elif page_type == "attendees" and extract_attendees:
        wanted = ["attendee"]

    return wanted


def _parse_llm_rows(
    data: Any,
    *,
    wanted: list[str],
    page_language: str,
) -> list[dict[str, Any]]:
    if not isinstance(data, list):
        return []
    results: list[dict[str, Any]] = []
    for row in data[:80]:
        if not isinstance(row, dict):
            continue
        name = (row.get("name") or "").strip()
        etype = (row.get("entity_type") or "").strip().lower()
        if not name or etype not in wanted or etype not in VALID_ENTITY_TYPES:
            continue
        conf = row.get("confidence")
        try:
            conf_f = float(conf) if conf is not None else 0.6
        except (TypeError, ValueError):
            conf_f = 0.6
        lang = normalize_lang_code(row.get("language") or "") or normalize_lang_code(
            page_language
        )
        results.append(
            {
                "entity_type": etype,
                "language": lang,
                "name": name[:512],
                "title": (row.get("title") or "")[:512],
                "company": (row.get("company") or "")[:512],
                "tier": (row.get("tier") or "")[:128],
                "bio": (row.get("bio") or "")[:4000],
                "name_en": (row.get("name_en") or "")[:512],
                "title_en": (row.get("title_en") or "")[:512],
                "company_en": (row.get("company_en") or "")[:512],
                "tier_en": (row.get("tier_en") or "")[:128],
                "bio_en": (row.get("bio_en") or "")[:4000],
                "photo_url": (row.get("photo_url") or "")[:2000],
                "website": (row.get("website") or "")[:2000],
                "linkedin_url": (row.get("linkedin_url") or "")[:2000],
                "twitter_url": (row.get("twitter_url") or "")[:2000],
                "evidence_snippet": (row.get("evidence_snippet") or "")[:1000],
                "confidence": max(0.0, min(conf_f, 1.0)),
                "extraction_method": "llm",
                "raw": row,
            }
        )
    return results


def _llm_extract_chunk(
    *,
    client,
    snippet: str,
    page_url: str,
    page_type: str,
    wanted: list[str],
    page_language: str,
    translate_to_english: bool,
) -> list[dict[str, Any]]:
    types_str = ", ".join(wanted)
    lang_hint = normalize_lang_code(page_language) or "auto-detect"
    translate_block = ""
    if translate_to_english:
        translate_block = """
  "name_en": "English transliteration or translation of name when helpful",
  "title_en": "English translation of title/role, else empty",
  "company_en": "English translation of company if different, else empty",
  "tier_en": "English sponsor tier if applicable, else empty",
  "bio_en": "English translation of bio (short), else empty",
"""

    prompt = f"""You extract structured event website entities from pages in ANY language.

Page URL: {page_url}
Page type hint: {page_type}
Detected page language (ISO 639-1, may be wrong): {lang_hint}
Extract only these entity types: {types_str}

Entity type guide:
- speaker: keynote/session speakers, presenters, panelists (extract EVERY named person with a role)
- sponsor: sponsoring brands/companies (use tier when shown)
- exhibitor: booth/stand companies
- attendee: listed participants/delegates/guests
- other: organizers, committee, media partners — use title for their role

IMPORTANT: Agenda/lineup pages often list many people as:
  Name
  https://linkedin.com/in/...
  Title
  Company
Extract ALL of them in this chunk — do not stop after the first few keynotes.

Page text chunk:
\"\"\"
{snippet[:LLM_MAX_CHARS]}
\"\"\"

Return ONLY a JSON array (no markdown). Each object:
{{
  "entity_type": "speaker|sponsor|exhibitor|attendee|other",
  "language": "ISO 639-1",
  "name": "required — original spelling",
  "title": "job title / role",
  "company": "company/org",
  "tier": "sponsor tier if any",
  "bio": "short bio if present",
{translate_block}  "photo_url": "",
  "website": "",
  "linkedin_url": "linkedin URL if present",
  "twitter_url": "twitter/x URL if present",
  "evidence_snippet": "short supporting quote",
  "confidence": 0.0 to 1.0
}}

Rules:
- Extract every clearly listed person/company in THIS chunk.
- Do not invent LinkedIn URLs.
- Skip navigation/footer chrome.
- Max 80 entities for this chunk.
"""

    try:
        response = client.chat.completions.create(
            model=DEFAULT_MODEL,
            messages=[{"role": "user", "content": prompt}],
            max_tokens=6000,
            temperature=0.1,
        )
        try:
            from apps.billing.services.credits.providers import record_llm_usage

            record_llm_usage(
                provider="openai",
                usage=getattr(response, "usage", None),
                model=DEFAULT_MODEL,
            )
        except Exception:
            pass
        content = (response.choices[0].message.content or "").strip()
        content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content, flags=re.I)
        data = json.loads(content)
        return _parse_llm_rows(data, wanted=wanted, page_language=page_language)
    except Exception as exc:
        logger.warning("LLM extract failed for %s: %s", page_url, exc)
        return []


def extract_entities_from_text(
    *,
    text: str,
    page_url: str,
    page_type: str,
    extract_speakers: bool = True,
    extract_sponsors: bool = True,
    extract_exhibitors: bool = True,
    extract_attendees: bool = True,
    extract_other: bool = True,
    page_language: str = "",
    translate_to_english: bool = True,
) -> list[dict[str, Any]]:
    """
    Return entity dicts from heuristics + chunked LLM extraction.
    """
    snippet = (text or "").strip()
    if len(snippet) < 40:
        return []

    wanted = _wanted_types(
        page_type,
        extract_speakers=extract_speakers,
        extract_sponsors=extract_sponsors,
        extract_exhibitors=extract_exhibitors,
        extract_attendees=extract_attendees,
        extract_other=extract_other,
    )
    if not wanted:
        return []

    results: list[dict[str, Any]] = []

    # Deterministic lineup parse (LinkedIn blocks) — catches dense agenda pages
    if "speaker" in wanted or "attendee" in wanted:
        etype = "attendee" if page_type == "attendees" and "attendee" in wanted else "speaker"
        if etype not in wanted:
            etype = "speaker" if "speaker" in wanted else "attendee"
        heuristic = extract_people_from_lineup_text(
            snippet,
            entity_type=etype,
            page_language=page_language,
        )
        results.extend(heuristic)

    client = _openai_client()
    if not client:
        if not results:
            logger.warning(
                "OPENAI_API_KEY missing — skipping LLM extraction for %s", page_url
            )
        return results

    chunks = prefer_profile_dense_slices(snippet, chunk_size=LLM_MAX_CHARS)
    for chunk in chunks[:LLM_MAX_CHUNKS]:
        results.extend(
            _llm_extract_chunk(
                client=client,
                snippet=chunk,
                page_url=page_url,
                page_type=page_type,
                wanted=wanted,
                page_language=page_language,
                translate_to_english=translate_to_english,
            )
        )

    return results
