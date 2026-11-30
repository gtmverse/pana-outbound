"""Orchestrate site scrape jobs: crawl → classify → extract → persist."""

from __future__ import annotations

import logging
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.platform.models.site_scrape import SiteScrapeEntity, SiteScrapeJob, SiteScrapePage
from apps.platform.services.site_intelligence.assets import enrich_entities_with_assets
from apps.platform.services.site_intelligence.classify import (
    classify_page,
    page_relevant_for_extraction,
    text_looks_relevant,
)
from apps.platform.services.site_intelligence.crawler import crawl_site, normalize_url
from apps.platform.services.site_intelligence.extract import extract_entities_from_text
from apps.platform.services.site_intelligence.normalize import merge_entities

logger = logging.getLogger(__name__)


def _default_options(options: dict | None) -> dict[str, Any]:
    opts = dict(options or {})
    selected_raw = opts.get("selected_urls") or []
    selected_urls: list[str] = []
    if isinstance(selected_raw, list):
        for item in selected_raw:
            u = normalize_url(str(item or ""))
            if u and u not in selected_urls:
                selected_urls.append(u)
    # Default False for new jobs. Legacy jobs (option missing) keep prior multi-page/BFS.
    if "follow_internal_links" in opts:
        follow_internal_links = opts.get("follow_internal_links") is True
    else:
        follow_internal_links = True
    return {
        "max_pages": int(opts.get("max_pages") or 15),
        "extract_speakers": opts.get("extract_speakers", True) is not False,
        "extract_sponsors": opts.get("extract_sponsors", True) is not False,
        "extract_exhibitors": opts.get("extract_exhibitors", True) is not False,
        "extract_attendees": opts.get("extract_attendees", True) is not False,
        "extract_other": opts.get("extract_other", True) is not False,
        "translate_to_english": opts.get("translate_to_english", True) is not False,
        "use_browser": opts.get("use_browser", True) is not False,
        "follow_internal_links": follow_internal_links,
        "selected_urls": selected_urls,
        "reextract_only": bool(opts.get("reextract_only")),
    }


def _update_job(job: SiteScrapeJob, **fields) -> None:
    for key, value in fields.items():
        setattr(job, key, value)
    job.save(update_fields=[*fields.keys(), "updated_at"])


def run_site_scrape_job(job_id: str, *, reextract_only: bool = False) -> dict[str, Any]:
    job = SiteScrapeJob.objects.get(id=job_id)
    options = _default_options(job.options)
    if reextract_only:
        options["reextract_only"] = True

    stats: dict[str, Any] = {
        "phase": "starting",
        "pages_fetched": 0,
        "pages_classified": 0,
        "pages_extracted": 0,
        "entities_created": 0,
        "browser_fetches": 0,
        "errors": [],
    }

    try:
        extract_speakers = options["extract_speakers"]
        extract_sponsors = options["extract_sponsors"]
        extract_exhibitors = options["extract_exhibitors"]
        extract_attendees = options["extract_attendees"]
        extract_other = options["extract_other"]
        translate_to_english = options["translate_to_english"]
        languages_seen: set[str] = set()

        if not options["reextract_only"]:
            _update_job(
                job,
                status=SiteScrapeJob.Status.CRAWLING,
                stats={**stats, "phase": "crawling"},
                error_message="",
            )
            # Fresh crawl: clear previous pages/entities
            job.pages.all().delete()
            job.entities.all().delete()

            seed = normalize_url(job.seed_url)
            selected_urls = options.get("selected_urls") or []
            follow_internal_links = options.get("follow_internal_links") is True
            if not follow_internal_links:
                # Defense in depth: never BFS / path-hint when opt-in is off.
                selected_urls = [seed] if seed else []
                max_pages = 1
            else:
                max_pages = options["max_pages"]
            crawled = crawl_site(
                seed,
                max_pages=max_pages,
                use_browser=options["use_browser"],
                selected_urls=selected_urls or None,
            )
            stats["follow_internal_links"] = follow_internal_links
            stats["pages_fetched"] = len(crawled)
            if crawled and isinstance(crawled[0].get("_crawl_meta"), dict):
                meta = crawled[0]["_crawl_meta"]
                stats["browser_fetches"] = int(meta.get("browser_fetches") or 0)
                stats["skipped_duplicates"] = int(meta.get("skipped_duplicates") or 0)
                stats["selected_mode"] = bool(meta.get("selected_mode"))

            _update_job(
                job,
                status=SiteScrapeJob.Status.CLASSIFYING,
                stats={**stats, "phase": "classifying"},
            )

            page_rows: list[SiteScrapePage] = []
            for item in crawled:
                meta = classify_page(
                    item.get("url") or "",
                    title=item.get("title") or "",
                    text=item.get("text") or "",
                )
                lang = (item.get("language") or "").strip()
                lang_meta = item.get("language_meta") or {}
                if lang:
                    languages_seen.add(lang)
                assets = item.get("assets") or {"images": [], "links": []}
                page = SiteScrapePage.objects.create(
                    job=job,
                    url=(item.get("url") or "")[:2000],
                    page_type=meta["page_type"],
                    http_status=item.get("http_status"),
                    title=(item.get("title") or "")[:512],
                    raw_markdown=item.get("text") or "",
                    language=lang[:16],
                    classify_meta={
                        **meta,
                        "language": lang_meta,
                        "assets": assets,
                        "fetch_mode": item.get("fetch_mode") or "static",
                        "browser_error": item.get("browser_error") or "",
                        "iframe_srcs": item.get("iframe_srcs") or [],
                        "frames_harvested": int(item.get("frames_harvested") or 0),
                    },
                    fetched_at=timezone.now(),
                )
                page_rows.append(page)
            stats["pages_classified"] = len(page_rows)
        else:
            page_rows = list(job.pages.all())
            stats["pages_fetched"] = len(page_rows)
            stats["pages_classified"] = len(page_rows)
            for p in page_rows:
                if p.language:
                    languages_seen.add(p.language)
            job.entities.all().delete()

        _update_job(
            job,
            status=SiteScrapeJob.Status.EXTRACTING,
            stats={**stats, "phase": "extracting", "languages": sorted(languages_seen)},
        )

        raw_entities: list[dict[str, Any]] = []
        for page in page_rows:
            relevant = page_relevant_for_extraction(
                page.page_type,
                extract_speakers=extract_speakers,
                extract_sponsors=extract_sponsors,
                extract_exhibitors=extract_exhibitors,
                extract_attendees=extract_attendees,
                extract_other=extract_other,
            )
            if not relevant and not text_looks_relevant(page.raw_markdown):
                continue
            if not (page.raw_markdown or "").strip():
                continue

            extracted = extract_entities_from_text(
                text=page.raw_markdown,
                page_url=page.url,
                page_type=page.page_type,
                extract_speakers=extract_speakers,
                extract_sponsors=extract_sponsors,
                extract_exhibitors=extract_exhibitors,
                extract_attendees=extract_attendees,
                extract_other=extract_other,
                page_language=page.language or "",
                translate_to_english=translate_to_english,
            )
            assets = (page.classify_meta or {}).get("assets") or {}
            extracted = enrich_entities_with_assets(
                extracted,
                assets,
                page_url=page.url,
            )
            stats["pages_extracted"] += 1
            for row in extracted:
                row["source_page_id"] = str(page.id)
                if row.get("language"):
                    languages_seen.add(row["language"])
                raw_entities.append(row)

        merged = merge_entities(raw_entities)
        to_create: list[SiteScrapeEntity] = []
        page_map = {str(p.id): p for p in page_rows}
        for row in merged:
            source = page_map.get(str(row.get("source_page_id") or ""))
            to_create.append(
                SiteScrapeEntity(
                    job=job,
                    source_page=source,
                    entity_type=row["entity_type"],
                    name=row["name"],
                    title=row.get("title") or "",
                    company=row.get("company") or "",
                    tier=row.get("tier") or "",
                    bio=row.get("bio") or "",
                    language=(row.get("language") or (source.language if source else "") or "")[
                        :16
                    ],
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
                    raw=row.get("raw") or {},
                )
            )

        with transaction.atomic():
            SiteScrapeEntity.objects.bulk_create(to_create, batch_size=100)

        stats["entities_created"] = len(to_create)
        counts = {
            "speaker": sum(1 for e in to_create if e.entity_type == "speaker"),
            "sponsor": sum(1 for e in to_create if e.entity_type == "sponsor"),
            "exhibitor": sum(1 for e in to_create if e.entity_type == "exhibitor"),
            "attendee": sum(1 for e in to_create if e.entity_type == "attendee"),
            "other": sum(1 for e in to_create if e.entity_type == "other"),
        }
        stats["entity_counts"] = counts
        stats["languages"] = sorted(languages_seen)
        stats["phase"] = "completed"

        _update_job(
            job,
            status=SiteScrapeJob.Status.COMPLETED,
            stats=stats,
            completed_at=timezone.now(),
            error_message="",
        )
        return {"job_id": str(job.id), "stats": stats}

    except Exception as exc:
        logger.exception("Site scrape job %s failed", job_id)
        stats["phase"] = "failed"
        stats.setdefault("errors", []).append(str(exc))
        _update_job(
            job,
            status=SiteScrapeJob.Status.FAILED,
            stats=stats,
            error_message=str(exc)[:2000],
            completed_at=timezone.now(),
        )
        raise


def _safe_url(value: Any) -> str:
    import re

    s = (value or "").strip()
    if not s:
        return ""
    if s.startswith("//"):
        s = f"https:{s}"
    if len(s) > 2000:
        return ""
    # Django URLField is picky; blank relative / invalid values
    if not re.match(r"^https?://", s, re.I):
        return ""
    return s


def enqueue_site_scrape(job_id: str, *, reextract_only: bool = False) -> dict[str, Any]:
    """Queue via Celery when possible, else background thread."""
    import threading

    from django.conf import settings

    from apps.platform.tasks import run_site_scrape_async

    use_celery = not getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False)
    if use_celery:
        try:
            run_site_scrape_async.delay(str(job_id), reextract_only)
            return {"queued": True, "mode": "celery"}
        except Exception:
            pass

    def _worker():
        from django.db import close_old_connections

        close_old_connections()
        try:
            run_site_scrape_async(str(job_id), reextract_only)
        finally:
            close_old_connections()

    threading.Thread(target=_worker, name=f"site-scrape-{job_id}", daemon=True).start()
    return {"queued": True, "mode": "thread"}
