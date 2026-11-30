"""Ingest Chrome-extension visual captures into SiteScrape jobs."""

from __future__ import annotations

import logging
import re
from typing import Any
from uuid import UUID

from django.db import transaction
from django.utils import timezone

from apps.platform.models.site_scrape import SiteScrapeEntity, SiteScrapeJob, SiteScrapePage
from apps.platform.services.site_intelligence.assets import enrich_entities_with_assets
from apps.platform.services.site_intelligence.classify import classify_page
from apps.platform.services.site_intelligence.crawler import (
    html_to_text,
    normalize_url,
)
from apps.platform.services.site_intelligence.extract import extract_entities_from_text
from apps.platform.services.site_intelligence.normalize import (
    _linkedin_key,
    _name_key,
    merge_entities,
)
from apps.platform.services.site_intelligence.runner import _safe_url

logger = logging.getLogger(__name__)

HINT_TO_PAGE_TYPE = {
    "speaker": SiteScrapePage.PageType.SPEAKERS,
    "speakers": SiteScrapePage.PageType.SPEAKERS,
    "sponsor": SiteScrapePage.PageType.SPONSORS,
    "sponsors": SiteScrapePage.PageType.SPONSORS,
    "exhibitor": SiteScrapePage.PageType.EXHIBITORS,
    "exhibitors": SiteScrapePage.PageType.EXHIBITORS,
    "attendee": SiteScrapePage.PageType.ATTENDEES,
    "attendees": SiteScrapePage.PageType.ATTENDEES,
    "other": SiteScrapePage.PageType.OTHER,
}

MAX_HTML_CHARS = 500_000
MAX_TEXT_CHARS = 80_000


def _strip_noisy_attrs(html: str) -> str:
    """Keep structure but drop huge style/script blobs before storage."""
    if not html:
        return ""
    cleaned = re.sub(
        r"<(script|style|noscript|svg)[^>]*>.*?</\1>",
        " ",
        html,
        flags=re.I | re.S,
    )
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned[:MAX_HTML_CHARS]


def _resolve_page_type(entity_type_hint: str, page_url: str, title: str, text: str) -> str:
    hint = (entity_type_hint or "").strip().lower()
    if hint in HINT_TO_PAGE_TYPE:
        return HINT_TO_PAGE_TYPE[hint]
    meta = classify_page(page_url, title=title, text=text)
    return meta.get("page_type") or SiteScrapePage.PageType.OTHER


def _extract_flags(entity_type_hint: str) -> dict[str, bool]:
    hint = (entity_type_hint or "").strip().lower()
    if hint in ("speaker", "speakers"):
        return {
            "extract_speakers": True,
            "extract_sponsors": False,
            "extract_exhibitors": False,
            "extract_attendees": False,
            "extract_other": False,
        }
    if hint in ("sponsor", "sponsors"):
        return {
            "extract_speakers": False,
            "extract_sponsors": True,
            "extract_exhibitors": False,
            "extract_attendees": False,
            "extract_other": False,
        }
    if hint in ("exhibitor", "exhibitors"):
        return {
            "extract_speakers": False,
            "extract_sponsors": False,
            "extract_exhibitors": True,
            "extract_attendees": False,
            "extract_other": False,
        }
    if hint in ("attendee", "attendees"):
        return {
            "extract_speakers": False,
            "extract_sponsors": False,
            "extract_exhibitors": False,
            "extract_attendees": True,
            "extract_other": False,
        }
    return {
        "extract_speakers": True,
        "extract_sponsors": True,
        "extract_exhibitors": True,
        "extract_attendees": True,
        "extract_other": True,
    }


@transaction.atomic
def ingest_extension_capture(
    *,
    page_url: str,
    html: str = "",
    text: str = "",
    page_title: str = "",
    entity_type_hint: str = "",
    css_selector: str = "",
    frame_url: str = "",
    directory_entry_id: UUID | str | None = None,
    job_id: UUID | str | None = None,
    user=None,
    auto_confirm: bool = False,
    translate_to_english: bool = True,
) -> dict[str, Any]:
    """
    Create or append a SiteScrape job from a browser visual selection.

    Runs the same LLM/heuristic extractors as the server crawl pipeline,
    then persists pending (or confirmed) SiteScrapeEntity rows for admin review.
    """
    from apps.platform.models.event_directory import EventDirectoryEntry

    url = normalize_url(page_url or "")
    if not url:
        raise ValueError("page_url is required.")

    cleaned_html = _strip_noisy_attrs(html or "")
    plain = (text or "").strip()
    if not plain and cleaned_html:
        plain = html_to_text(cleaned_html, max_chars=MAX_TEXT_CHARS)
    plain = (plain or "")[:MAX_TEXT_CHARS]
    if not plain.strip():
        raise ValueError("Selection has no extractable text. Select a denser container.")

    title = (page_title or "")[:512]
    page_type = _resolve_page_type(entity_type_hint, url, title, plain)
    flags = _extract_flags(entity_type_hint)

    directory_entry = None
    if directory_entry_id:
        directory_entry = EventDirectoryEntry.objects.filter(id=directory_entry_id).first()
        if directory_entry is None:
            raise ValueError("directory_entry_id not found.")

    job = None
    if job_id:
        job = SiteScrapeJob.objects.select_for_update().filter(id=job_id).first()
        if job is None:
            raise ValueError("job_id not found.")

    if job is None:
        job = SiteScrapeJob.objects.create(
            seed_url=url,
            status=SiteScrapeJob.Status.EXTRACTING,
            started_by=user if getattr(user, "is_authenticated", False) else None,
            directory_entry=directory_entry,
            options={
                "source": "chrome_extension",
                "translate_to_english": bool(translate_to_english),
                **flags,
            },
            stats={"phase": "extension_extracting", "source": "chrome_extension"},
        )
    else:
        opts = dict(job.options or {})
        opts["source"] = opts.get("source") or "chrome_extension"
        job.options = opts
        if directory_entry and not job.directory_entry_id:
            job.directory_entry = directory_entry
        job.status = SiteScrapeJob.Status.EXTRACTING
        job.stats = {
            **(job.stats or {}),
            "phase": "extension_extracting",
            "source": "chrome_extension",
        }
        job.save(
            update_fields=[
                "options",
                "directory_entry",
                "status",
                "stats",
                "updated_at",
            ]
        )

    page = SiteScrapePage.objects.create(
        job=job,
        url=url,
        page_type=page_type,
        http_status=200,
        title=title,
        raw_markdown=plain,
        language="",
        classify_meta={
            "source": "chrome_extension",
            "css_selector": (css_selector or "")[:2000],
            "frame_url": (frame_url or "")[:2000],
            "in_iframe": bool(frame_url and frame_url != url),
            "html_chars": len(cleaned_html),
            "entity_type_hint": (entity_type_hint or "")[:64],
            "html_preview": cleaned_html[:8000],
        },
        fetched_at=timezone.now(),
    )

    extracted = extract_entities_from_text(
        text=plain,
        page_url=url,
        page_type=page_type,
        extract_speakers=flags["extract_speakers"],
        extract_sponsors=flags["extract_sponsors"],
        extract_exhibitors=flags["extract_exhibitors"],
        extract_attendees=flags["extract_attendees"],
        extract_other=flags["extract_other"],
        page_language="",
        translate_to_english=bool(translate_to_english),
    )
    extracted = enrich_entities_with_assets(
        extracted,
        {},
        page_url=url,
    )
    for row in extracted:
        row["source_page_id"] = str(page.id)

    merged = merge_entities(extracted)

    existing_keys: set[str] = set()
    for e in SiteScrapeEntity.objects.filter(job=job).only(
        "entity_type", "name", "company", "linkedin_url"
    ):
        existing_keys.add(_name_key(e.entity_type, e.name, e.company or ""))
        li = _linkedin_key(e.entity_type, e.linkedin_url or "")
        if li:
            existing_keys.add(li)

    new_rows: list[dict[str, Any]] = []
    for row in merged:
        name = (row.get("name") or "").strip()
        if not name:
            continue
        etype = (row.get("entity_type") or "").strip()
        nkey = _name_key(etype, name, row.get("company") or "")
        lkey = _linkedin_key(etype, row.get("linkedin_url") or "")
        if nkey in existing_keys or (lkey and lkey in existing_keys):
            continue
        new_rows.append(row)

    review_status = (
        SiteScrapeEntity.ReviewStatus.CONFIRMED
        if auto_confirm
        else SiteScrapeEntity.ReviewStatus.PENDING
    )
    to_create: list[SiteScrapeEntity] = []
    for row in new_rows:
        to_create.append(
            SiteScrapeEntity(
                job=job,
                source_page=page,
                entity_type=row["entity_type"],
                name=(row.get("name") or "")[:512],
                title=(row.get("title") or "")[:512],
                company=(row.get("company") or "")[:512],
                tier=(row.get("tier") or "")[:128],
                bio=row.get("bio") or "",
                language=(row.get("language") or "")[:16],
                name_en=row.get("name_en") or "",
                title_en=row.get("title_en") or "",
                company_en=row.get("company_en") or "",
                tier_en=row.get("tier_en") or "",
                bio_en=row.get("bio_en") or "",
                photo_url=_safe_url(row.get("photo_url")),
                website=_safe_url(row.get("website")),
                linkedin_url=_safe_url(row.get("linkedin_url")),
                twitter_url=_safe_url(row.get("twitter_url")),
                evidence_snippet=row.get("evidence_snippet") or "",
                confidence=float(row.get("confidence") or 0.5),
                extraction_method=row.get("extraction_method") or "llm",
                review_status=review_status,
                raw={
                    **(row.get("raw") or {}),
                    "source": "chrome_extension",
                    "css_selector": css_selector or "",
                },
            )
        )

    if to_create:
        SiteScrapeEntity.objects.bulk_create(to_create, batch_size=100)

    counts = {
        "speaker": SiteScrapeEntity.objects.filter(
            job=job, entity_type="speaker"
        ).count(),
        "sponsor": SiteScrapeEntity.objects.filter(
            job=job, entity_type="sponsor"
        ).count(),
        "exhibitor": SiteScrapeEntity.objects.filter(
            job=job, entity_type="exhibitor"
        ).count(),
        "attendee": SiteScrapeEntity.objects.filter(
            job=job, entity_type="attendee"
        ).count(),
        "other": SiteScrapeEntity.objects.filter(job=job, entity_type="other").count(),
    }
    stats = {
        **(job.stats or {}),
        "phase": "completed",
        "source": "chrome_extension",
        "pages_captured": SiteScrapePage.objects.filter(job=job).count(),
        "entities_created_this_capture": len(to_create),
        "entities_total": sum(counts.values()),
        "entity_counts": counts,
    }
    job.status = SiteScrapeJob.Status.COMPLETED
    job.stats = stats
    job.completed_at = timezone.now()
    job.error_message = ""
    job.save(
        update_fields=[
            "status",
            "stats",
            "completed_at",
            "error_message",
            "updated_at",
        ]
    )

    created_payload = [
        {
            "id": str(e.id),
            "entity_type": e.entity_type,
            "name": e.name,
            "title": e.title,
            "company": e.company,
            "tier": e.tier,
            "linkedin_url": e.linkedin_url,
            "website": e.website,
            "photo_url": e.photo_url,
            "confidence": e.confidence,
            "review_status": e.review_status,
        }
        for e in to_create
    ]

    logger.info(
        "Extension capture job=%s page=%s created=%s",
        job.id,
        page.id,
        len(to_create),
    )
    return {
        "job_id": str(job.id),
        "page_id": str(page.id),
        "page_type": page_type,
        "directory_entry_id": str(job.directory_entry_id)
        if job.directory_entry_id
        else None,
        "entities_created": len(to_create),
        "entities_total": sum(counts.values()),
        "entity_counts": counts,
        "entities": created_payload,
        "stats": stats,
    }
