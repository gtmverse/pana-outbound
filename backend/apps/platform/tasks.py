import logging

from celery import shared_task
from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone

logger = logging.getLogger(__name__)


@shared_task(name="apps.platform.tasks.embed_directory_entry_task")
def embed_directory_entry_task(entry_id: str) -> str:
    from apps.platform.services.directory_embeddings import sync_entry_embedding_by_id

    return sync_entry_embedding_by_id(entry_id)


@shared_task(name="apps.platform.tasks.backfill_directory_embeddings_task")
def backfill_directory_embeddings_task(force: bool = False, limit: int | None = None) -> dict:
    from apps.platform.services.directory_embeddings import backfill_published_embeddings

    return backfill_published_embeddings(force=force, limit=limit)


@shared_task(bind=True, name="apps.platform.tasks.run_directory_import_async")
def run_directory_import_async(
    self,
    batch_id: str,
    user_id: str,
    upsert_by: str = "slug",
    use_ai_enrichment: bool = False,
    ai_mode: str = "gaps_only",
) -> dict:
    from apps.platform.models.event_directory import EventDirectoryImportBatch
    from apps.platform.services.csv_import import run_directory_import

    User = get_user_model()
    batch = EventDirectoryImportBatch.objects.get(id=batch_id)
    user = User.objects.get(id=user_id)

    try:
        if not batch.source_file:
            raise ValueError("Import file missing on batch")

        batch.source_file.open("rb")
        try:
            from apps.platform.services.csv_import import parse_upload

            rows, _ = parse_upload(batch.source_file)
        finally:
            batch.source_file.close()

        return run_directory_import(
            rows,
            user=user,
            filename=batch.filename,
            upsert_by=upsert_by,
            use_ai_enrichment=use_ai_enrichment,
            ai_mode=ai_mode,
            batch=batch,
        )
    except Exception as exc:
        logger.exception("Directory import failed for batch %s", batch_id)
        stats = dict(batch.stats or {})
        stats["phase"] = "failed"
        stats["fatal_error"] = str(exc)
        batch.stats = stats
        batch.status = EventDirectoryImportBatch.ImportStatus.FAILED
        batch.save(update_fields=["stats", "status"])
        raise


@shared_task(name="apps.platform.tasks.push_directory_to_webflow_job")
def push_directory_to_webflow_job(
    user_id: str,
    integration_id: str,
    entry_ids: list[str] | None = None,
) -> dict:
    """Background push: platform event-directory → Webflow CMS."""
    from django.db import close_old_connections

    from apps.platform.models.event_directory import EventDirectorySheetIntegration
    from apps.platform.services.webflow_integration import sync_platform_to_webflow

    close_old_connections()
    User = get_user_model()
    try:
        integration = EventDirectorySheetIntegration.objects.get(id=integration_id)
        user = User.objects.filter(id=user_id).first() or integration.connected_by
        if not user:
            user = User.objects.filter(is_superuser=True).first()
        if not user:
            integration.last_error = "No user available for Webflow push"
            integration.last_webflow_sync_stats = {
                "phase": "failed",
                "errors": [{"event": "*setup*", "error": integration.last_error}],
            }
            integration.save(
                update_fields=["last_error", "last_webflow_sync_stats", "updated_at"]
            )
            return {"error": integration.last_error}

        return sync_platform_to_webflow(
            user=user, integration=integration, entry_ids=entry_ids
        )
    except Exception as exc:
        logger.exception("Background Webflow push failed")
        try:
            integration = EventDirectorySheetIntegration.objects.filter(
                id=integration_id
            ).first()
            if integration:
                integration.last_error = str(exc)
                stats = dict(integration.last_webflow_sync_stats or {})
                stats["phase"] = "failed"
                stats.setdefault("errors", []).append(
                    {"event": "*job*", "error": str(exc)}
                )
                integration.last_webflow_sync_stats = stats
                integration.save(
                    update_fields=["last_error", "last_webflow_sync_stats", "updated_at"]
                )
        except Exception:
            logger.exception("Failed to persist Webflow push failure state")
        raise
    finally:
        close_old_connections()


@shared_task(bind=True, name="apps.platform.tasks.run_site_scrape_async")
def run_site_scrape_async(self, job_id: str, reextract_only: bool = False) -> dict:
    """Background crawl + AI extract for platform site scrape jobs."""
    from django.db import close_old_connections

    from apps.platform.services.site_intelligence import run_site_scrape_job

    close_old_connections()
    try:
        return run_site_scrape_job(job_id, reextract_only=reextract_only)
    finally:
        close_old_connections()


def enqueue_push_directory_to_webflow(
    *,
    user_id: str,
    integration_id: str,
    entry_ids: list[str] | None = None,
) -> dict:
    """
    Queue Webflow push without blocking the HTTP request.

    Always runs in a daemon thread so the browser gets an immediate 202, even when
    Celery is eager / no worker is running (common in local dev).
    """
    import threading

    from django.utils import timezone

    from apps.platform.models.event_directory import EventDirectorySheetIntegration

    integration = EventDirectorySheetIntegration.objects.get(id=integration_id)
    existing = integration.last_webflow_sync_stats or {}
    if existing.get("phase") == "running":
        age = (timezone.now() - integration.updated_at).total_seconds()
        # Allow restart if a previous job looks stuck (e.g. server restart mid-push).
        if age < 15 * 60:
            return {
                "queued": False,
                "already_running": True,
                "status_hint": existing,
            }

    cleaned = None
    if entry_ids is not None:
        cleaned = [
            str(i).strip()
            for i in entry_ids
            if str(i).strip() and not str(i).startswith("new-")
        ]

    integration.last_error = ""
    integration.last_webflow_sync_stats = {
        "phase": "running",
        "processed": 0,
        "total": len(cleaned) if cleaned is not None else 0,
        "created": 0,
        "updated": 0,
        "published": 0,
        "errors": [],
        "message": (
            f"Starting Webflow push for {len(cleaned)} selected event(s)…"
            if cleaned is not None
            else "Starting Webflow push…"
        ),
        "entry_ids": cleaned,
    }
    integration.save(update_fields=["last_error", "last_webflow_sync_stats", "updated_at"])

    def _run():
        from django.db import close_old_connections

        close_old_connections()
        try:
            push_directory_to_webflow_job.run(
                str(user_id),
                str(integration_id),
                cleaned,
            )
        except Exception:
            logger.exception("Threaded Webflow push failed")
        finally:
            close_old_connections()

    threading.Thread(target=_run, name="webflow-push", daemon=True).start()
    return {"queued": True, "mode": "thread", "entry_ids": cleaned}


class WebhookGiveUp(Exception):
    """4xx responses that must not be retried."""


@shared_task(
    bind=True,
    name="apps.platform.tasks.deliver_platform_agent_webhook",
    max_retries=5,
    autoretry_for=(Exception,),
    dont_autoretry_for=(WebhookGiveUp,),
    retry_backoff=True,
    retry_backoff_max=600,
    retry_jitter=True,
)
def deliver_platform_agent_webhook(self, event_type: str, envelope: dict):
    from apps.platform.services.agent_notify import bump_counter
    from apps.platform.services.agent_webhook import deliver_once

    try:
        deliver_once(event_type, envelope or {}, attempt=self.request.retries + 1)
    except WebhookGiveUp:
        _mark_thin_results_delivery_failed(event_type, envelope)
        raise
    except Exception:
        if int(self.request.retries or 0) >= int(self.max_retries or 0):
            bump_counter("webhooks_failed")
            _mark_thin_results_delivery_failed(event_type, envelope)
        raise


@shared_task(name="apps.platform.tasks.notify_searcher_agent_results_task")
def notify_searcher_agent_results_task(job_id: str) -> None:
    from apps.platform.services.agent_notify import notify_searcher_agent_results

    notify_searcher_agent_results(job_id)


def _mark_thin_results_delivery_failed(event_type: str, envelope: dict) -> None:
    try:
        from apps.events.services.discovery_jobs import mark_agent_delivery_failed

        mark_agent_delivery_failed(event_type, envelope or {})
    except Exception:
        logger.exception("Agent delivery failure was not recorded")


@shared_task(name="apps.platform.tasks.reverify_published_directory_urls")
def reverify_published_directory_urls() -> dict:
    """Flag published events whose official page is gone or no longer names the event."""
    if not getattr(settings, "EXTERNAL_AGENT_MAINTENANCE_ENABLED", False):
        return {"skipped": True}
    from django.db.models import F

    from apps.events.services.discovery_validate import fetch_discovery_page
    from apps.events.services.discovery_verify import verification_from_page
    from apps.platform.models.event_directory import DirectoryReviewStatus, EventDirectoryEntry, EventDirectoryStatus

    batch = int(getattr(settings, "EXTERNAL_AGENT_REVERIFY_BATCH", 40) or 40)
    rows = list(
        EventDirectoryEntry.objects.filter(
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
        )
        .exclude(event_url="")
        .order_by(F("url_checked_at").asc(nulls_first=True))[:batch]
    )
    broken = changed = ok = 0
    now = timezone.now()
    for entry in rows:
        evidence = fetch_discovery_page(entry.event_url)
        page_text = " ".join(part for part in (evidence.title, evidence.text) if part)
        payload = dict(entry.payload or {}) if isinstance(entry.payload, dict) else {}
        failures = int(payload.get("url_check_failures") or 0)
        if evidence.error or not page_text:
            failures += 1
            payload["url_check_failures"] = failures
            if failures >= 2:
                entry.url_health = "broken"
                broken += 1
            else:
                entry.url_health = entry.url_health or ""
        else:
            payload["url_check_failures"] = 0
            report = verification_from_page(
                name=entry.name,
                start=entry.start_date,
                end=entry.end_date,
                location=entry.location,
                page_text=page_text,
            )
            if not (report.get("checks") or {}).get("name"):
                entry.url_health = "changed"
                changed += 1
            else:
                entry.url_health = "ok"
                ok += 1
        entry.payload = payload
        entry.url_checked_at = now
        entry.save(update_fields=["url_health", "url_checked_at", "payload", "updated_at"])
    return {"ok": ok, "broken": broken, "changed": changed, "checked": len(rows)}


@shared_task(name="apps.platform.tasks.emit_next_edition_needed")
def emit_next_edition_needed() -> dict:
    """Ask the agent for a future edition of past events that have none."""
    if not getattr(settings, "EXTERNAL_AGENT_MAINTENANCE_ENABLED", False):
        return {"skipped": True}
    from django.db.models import F

    from apps.events.services.discovery_verify import names_similar
    from apps.platform.models.event_directory import DirectoryReviewStatus, EventDirectoryEntry, EventDirectoryStatus
    from apps.platform.services.agent_webhook import emit_next_edition

    today = timezone.localdate()
    past_rows = list(
        EventDirectoryEntry.objects.filter(
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            schedule_flag="past",
        ).order_by(F("next_edition_checked_at").asc(nulls_first=True))[:100]
    )
    upcoming = list(
        EventDirectoryEntry.objects.filter(
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            start_date__gte=today,
        ).only("id", "name", "start_date")
    )
    sent = 0
    checked_at = timezone.now()
    for entry in past_rows:
        entry.next_edition_checked_at = checked_at
        has_next = any(
            future.start_date
            and entry.start_date
            and future.start_date.year > entry.start_date.year
            and names_similar(entry.name, future.name)
            for future in upcoming
        )
        if has_next or not emit_next_edition(entry=entry):
            entry.save(update_fields=["next_edition_checked_at"])
            continue
        entry.next_edition_requested_at = checked_at
        entry.save(
            update_fields=[
                "next_edition_checked_at",
                "next_edition_requested_at",
                "updated_at",
            ]
        )
        sent += 1
    logger.info("Next-edition webhooks queued: %s", sent)
    return {"queued": sent}

