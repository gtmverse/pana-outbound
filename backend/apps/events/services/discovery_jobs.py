"""Queue AI Discover searches and reuse cached results."""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.discover_intent import keyword_intent

logger = logging.getLogger(__name__)


def _normalised_prompt(prompt: str) -> str:
    words = [part for part in (prompt or "").lower().split() if part]
    return " ".join(words)


def discovery_cache_key(prompt: str, workspace_id, icp_profile_id=None) -> str:
    intent = keyword_intent(prompt)
    payload = {
        "prompt": _normalised_prompt(prompt),
        "intent": intent.cache_payload(),
        "workspace": str(workspace_id),
    }
    if icp_profile_id:
        payload["icp_profile"] = str(icp_profile_id)
    if not intent.topics and not intent.cities and not intent.countries and not intent.regions:
        payload["intent"] = {}
    raw = json.dumps(payload, sort_keys=True, default=str)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return "discovery-result-v3:" + digest


def cached_discovery(prompt: str, workspace_id, icp_profile_id=None) -> dict | None:
    value = cache.get(discovery_cache_key(prompt, workspace_id, icp_profile_id))
    return value if isinstance(value, dict) else None


def store_discovery_cache(
    prompt: str, workspace_id, payload: dict, icp_profile_id=None
) -> None:
    matched = payload.get("matched_ids") if isinstance(payload, dict) else None
    if matched:
        seconds = int(getattr(settings, "DISCOVERY_CACHE_SECONDS", 86400) or 86400)
    else:
        seconds = int(getattr(settings, "DISCOVERY_EMPTY_CACHE_SECONDS", 600) or 600)
    try:
        cache.set(
            discovery_cache_key(prompt, workspace_id, icp_profile_id), payload, seconds
        )
    except Exception:
        logger.debug("Discovery cache write failed", exc_info=True)


def reusable_discovery_job(workspace_id, prompt: str, icp_profile_id=None):
    """A queued or running job for this prompt and ICP from the last 10 minutes."""
    cutoff = timezone.now() - timedelta(minutes=10)
    wanted = _normalised_prompt(prompt)
    if not wanted:
        return None
    recent = DiscoveryJob.objects.filter(
        workspace_id=workspace_id,
        status__in=(DiscoveryJobStatus.QUEUED, DiscoveryJobStatus.RUNNING),
        created_at__gte=cutoff,
        icp_profile_id=icp_profile_id,
    ).order_by("-created_at")
    for job in recent:
        if _normalised_prompt(job.prompt) == wanted:
            return job
    return None


def _day_key() -> str:
    return timezone.localdate().isoformat()


def _provider_jobs_today(workspace_id=None):
    start = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)
    qs = DiscoveryJob.objects.filter(provider_called=True, created_at__gte=start)
    if workspace_id is not None:
        qs = qs.filter(workspace_id=workspace_id)
    return qs


def limit_error(workspace_id, exclude_job_id=None) -> str:
    from django.db.models import Q

    limit = int(getattr(settings, "DISCOVERY_WORKSPACE_DAILY_LIMIT", 20) or 20)
    cap = float(getattr(settings, "DISCOVERY_DAILY_COST_CAP_USD", 25) or 25)
    estimate = float(getattr(settings, "DISCOVERY_ESTIMATED_COST_USD", 0.15) or 0.15)
    start = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)
    try:
        workspace_jobs = DiscoveryJob.objects.filter(
            workspace_id=workspace_id,
            created_at__gte=start,
            cache_hit=False,
        ).filter(
            Q(status__in=(DiscoveryJobStatus.QUEUED, DiscoveryJobStatus.RUNNING))
            | Q(provider_called=True)
        )
        global_jobs = _provider_jobs_today(None)
        if exclude_job_id is not None:
            workspace_jobs = workspace_jobs.exclude(id=exclude_job_id)
            global_jobs = global_jobs.exclude(id=exclude_job_id)
        workspace_count = workspace_jobs.count()
        global_count = global_jobs.count()
    except Exception:
        return ""
    if workspace_count >= limit:
        return f"This workspace has reached the daily AI search limit ({limit})."
    if (global_count * estimate) + estimate > cap:
        return "The daily AI discovery cost cap has been reached."
    return ""


def record_discovery_usage(workspace_id) -> None:
    return None


def create_discovery_job(
    *,
    workspace_id,
    user,
    prompt: str,
    curated_count: int = 0,
    force: bool = False,
    icp_profile=None,
) -> DiscoveryJob:
    icp_profile_id = getattr(icp_profile, "pk", None)
    existing = reusable_discovery_job(workspace_id, prompt, icp_profile_id)
    if existing is not None:
        return existing
    intent = keyword_intent(prompt)
    job = DiscoveryJob.objects.create(
        workspace_id=workspace_id,
        user=user if getattr(user, "is_authenticated", False) else None,
        prompt=prompt,
        icp_profile_id=icp_profile_id,
        parsed_intent=intent.cache_payload(),
        curated_count=max(0, int(curated_count or 0)),
        force=bool(force),
    )
    from django.db import transaction

    from apps.events.tasks import run_discovery_search_job

    job_id = str(job.id)

    def _enqueue():
        run_discovery_search_job.delay(job_id)

    transaction.on_commit(_enqueue)
    return job


def execute_discovery_job(job_id) -> dict:
    from apps.events.services import event_discovery

    from django.db import transaction

    with transaction.atomic():
        job = DiscoveryJob.objects.select_for_update().filter(id=job_id).first()
        if job is None:
            return {"ok": False, "error": "missing"}
        if job.status in (DiscoveryJobStatus.DONE, DiscoveryJobStatus.FAILED):
            return {"ok": job.status == DiscoveryJobStatus.DONE, "status": job.status}
        if job.status == DiscoveryJobStatus.RUNNING:
            return {"ok": True, "status": job.status}
        job.status = DiscoveryJobStatus.RUNNING
        job.started_at = timezone.now()
        job.save(update_fields=["status", "started_at"])

    cached = cached_discovery(job.prompt, job.workspace_id, job.icp_profile_id)
    if cached:
        job.cache_hit = True
        job.result_ids = list(cached.get("matched_ids") or [])
        job.result_count = len(job.result_ids)
        job.status = DiscoveryJobStatus.DONE
        job.finished_at = timezone.now()
        job.save(
            update_fields=[
                "cache_hit",
                "result_ids",
                "result_count",
                "status",
                "finished_at",
            ]
        )
        return {"ok": True, "cache_hit": True}

    blocked = limit_error(job.workspace_id, exclude_job_id=job.id)
    if blocked:
        job.status = DiscoveryJobStatus.FAILED
        job.error = blocked
        job.finished_at = timezone.now()
        job.save(update_fields=["status", "error", "finished_at"])
        return {"ok": False, "error": blocked}

    estimate = float(getattr(settings, "DISCOVERY_ESTIMATED_COST_USD", 0.15) or 0.15)
    try:
        from apps.billing.entitlements.gates import PlanGateError
        from apps.billing.services.credits.product import (
            ACTION_EVENT_DISCOVERY,
            assert_product_credits_available,
            charge_discovery_credits,
            product_credits_primary,
        )

        if product_credits_primary():
            assert_product_credits_available(job.workspace, ACTION_EVENT_DISCOVERY)
    except PlanGateError as exc:
        job.status = DiscoveryJobStatus.FAILED
        job.error = exc.message[:2000]
        job.finished_at = timezone.now()
        job.save(update_fields=["status", "error", "finished_at"])
        return {"ok": False, "error": job.error}
    except Exception:
        logger.exception("Discovery credit pre-check failed job=%s", job.id)

    job.provider_called = True
    job.cost_usd = estimate
    job.save(update_fields=["provider_called", "cost_usd"])
    cache_result = True
    try:
        stats = event_discovery.run_prompt_discovery_for_workspace(
            job.workspace_id,
            job.prompt,
            user=job.user,
            auto_submit=False,
            icp_profile=job.icp_profile,
        )
        try:
            charge_discovery_credits(
                workspace=job.workspace,
                workspace_id=job.workspace_id,
                job_id=str(job.id),
                user_id=getattr(job.user, "id", None),
            )
        except Exception:
            logger.exception("Failed to charge discovery credits job=%s", job.id)
    except OSError as exc:
        logger.warning("Discovery job %s could not resolve a URL: %s", job.id, exc)
        cache_result = False
        stats = {"matched_ids": [], "created": 0, "updated": 0, "provider": None}
    except Exception as exc:
        logger.exception("Discovery job %s failed", job.id)
        job.status = DiscoveryJobStatus.FAILED
        job.error = str(exc)[:2000]
        job.finished_at = timezone.now()
        job.save(update_fields=["status", "error", "finished_at"])
        return {"ok": False, "error": job.error}

    matched = [str(item) for item in (stats.get("matched_ids") or [])]
    record_discovery_usage(job.workspace_id)
    if cache_result:
        store_discovery_cache(
            job.prompt,
            job.workspace_id,
            {"matched_ids": matched, "provider": stats.get("provider")},
            job.icp_profile_id,
        )
    job.result_ids = matched
    job.result_count = len(matched)
    job.status = DiscoveryJobStatus.DONE
    job.finished_at = timezone.now()
    job.save(
        update_fields=["result_ids", "result_count", "status", "finished_at"]
    )
    if matched:
        workspace_id = str(job.workspace_id)
        prompt = job.prompt
        actor_id = str(job.user_id) if job.user_id else None
        job_id = str(job.id)
        matched_ids = list(matched)

        def _enqueue_directory_submit():
            from apps.events.tasks import auto_submit_discovered_to_directory_task

            kwargs = {
                "workspace_id": workspace_id,
                "matched_ids": matched_ids,
                "prompt": prompt,
                "actor_id": actor_id,
                "job_id": job_id,
            }
            try:
                auto_submit_discovered_to_directory_task.delay(**kwargs)
            except Exception:
                logger.exception(
                    "Could not enqueue directory auto-submit for job %s; running it now",
                    job_id,
                )
                auto_submit_discovered_to_directory_task(**kwargs)

        transaction.on_commit(_enqueue_directory_submit)
    return {"ok": True, "result_count": job.result_count}


def fail_stale_discovery_jobs(older_than_minutes: int = 10) -> int:
    """Mark queued or running jobs older than the cutoff as failed."""
    cutoff = timezone.now() - timedelta(minutes=older_than_minutes)
    return DiscoveryJob.objects.filter(
        status__in=(DiscoveryJobStatus.QUEUED, DiscoveryJobStatus.RUNNING),
        created_at__lt=cutoff,
    ).update(
        status=DiscoveryJobStatus.FAILED,
        error="Timed out.",
        finished_at=timezone.now(),
    )


def create_agent_only_job(
    *,
    workspace_id,
    user,
    prompt: str,
    curated_count: int = 0,
    force: bool = False,
) -> DiscoveryJob:
    """A finished job that waits for the research agent and does not call the AI provider."""
    intent = keyword_intent(prompt)
    now = timezone.now()
    return DiscoveryJob.objects.create(
        workspace_id=workspace_id,
        user=user if getattr(user, "is_authenticated", False) else None,
        prompt=prompt,
        parsed_intent=intent.cache_payload(),
        status=DiscoveryJobStatus.DONE,
        result_ids=[],
        result_count=0,
        curated_count=max(0, int(curated_count or 0)),
        force=bool(force),
        provider_called=False,
        finished_at=now,
    )


def mark_agent_requested(job, *, known_urls, source_job=None) -> DiscoveryJob:
    from django.db import transaction

    urls = [url for url in (known_urls or []) if url][:200]
    with transaction.atomic():
        locked = DiscoveryJob.objects.select_for_update().get(id=job.id)
        if source_job is not None:
            if source_job.workspace_id != locked.workspace_id:
                raise ValueError("Agent source job must belong to the same workspace.")
            locked.agent_source_job = source_job
            locked.agent_expected = True
            locked.agent_status = source_job.agent_status
            locked.agent_requested_at = source_job.agent_requested_at
            locked.known_urls = urls
        else:
            locked.agent_expected = True
            locked.agent_status = "pending"
            locked.agent_requested_at = timezone.now()
            locked.known_urls = urls
        locked.save(
            update_fields=[
                "agent_source_job",
                "agent_expected",
                "agent_status",
                "agent_requested_at",
                "known_urls",
            ]
        )
    return locked


def clear_agent_request(job) -> DiscoveryJob:
    """Drop a request that was marked before a webhook that was not sent."""
    from django.db import transaction

    with transaction.atomic():
        locked = DiscoveryJob.objects.select_for_update().get(id=job.id)
        locked.agent_expected = False
        locked.agent_status = ""
        locked.agent_requested_at = None
        locked.save(
            update_fields=["agent_expected", "agent_status", "agent_requested_at"]
        )
    return locked


def find_agent_source_job(*, workspace_id, prompt, exclude_id) -> DiscoveryJob | None:
    hours = int(getattr(settings, "EXTERNAL_AGENT_LATE_RESULTS_HOURS", 24) or 24)
    cutoff = timezone.now() - timedelta(hours=hours)
    wanted = _normalised_prompt(prompt)
    rows = DiscoveryJob.objects.filter(
        workspace_id=workspace_id,
        agent_expected=True,
        agent_source_job__isnull=True,
        agent_requested_at__gte=cutoff,
    ).exclude(id=exclude_id).order_by("-agent_requested_at")
    for row in rows[:50]:
        if _normalised_prompt(row.prompt) == wanted:
            return row
    return None


def attach_agent_results(job, entry_ids, *, final: bool = False) -> dict:
    from django.db import transaction

    incoming = []
    for item in entry_ids or []:
        text = str(item or "").strip()
        if text and text not in incoming:
            incoming.append(text)
    with transaction.atomic():
        locked = DiscoveryJob.objects.select_for_update().get(id=job.id)
        current = [str(item) for item in (locked.agent_result_ids or [])]
        added = []
        for item in incoming:
            if item in current or item in added:
                continue
            if len(current) + len(added) >= 200:
                break
            added.append(item)
        locked.agent_result_ids = current + added
        update_fields = ["agent_result_ids"]
        if final:
            locked.agent_status = "done"
            locked.agent_finished_at = timezone.now()
            update_fields.extend(["agent_status", "agent_finished_at"])
        locked.save(update_fields=update_fields)
        if added and getattr(settings, "EXTERNAL_AGENT_EMAIL_SEARCHER_RESULTS", False):
            job_id = str(locked.id)

            def _queue():
                from apps.platform.tasks import notify_searcher_agent_results_task

                notify_searcher_agent_results_task.delay(job_id)

            transaction.on_commit(_queue)
    job.agent_result_ids = locked.agent_result_ids
    job.agent_status = locked.agent_status
    job.agent_finished_at = locked.agent_finished_at
    return {"linked_count": len(added), "agent_status": locked.agent_status}


def agent_job_accepts_results(job) -> str:
    if not job.agent_expected or job.agent_source_job_id:
        return "discovery_job_id is not waiting for agent results."
    hours = int(getattr(settings, "EXTERNAL_AGENT_LATE_RESULTS_HOURS", 24) or 24)
    requested = job.agent_requested_at
    if requested is not None and requested < timezone.now() - timedelta(hours=hours):
        return "discovery_job_id is no longer accepting results."
    return ""


def time_out_agent_jobs() -> int:
    from django.db import transaction

    seconds = int(getattr(settings, "EXTERNAL_AGENT_RESULT_WAIT_SECONDS", 600) or 600)
    cutoff = timezone.now() - timedelta(seconds=seconds)
    with transaction.atomic():
        return DiscoveryJob.objects.select_for_update().filter(
            agent_status="pending",
            agent_source_job__isnull=True,
            agent_requested_at__lt=cutoff,
        ).update(agent_status="timed_out", agent_finished_at=timezone.now())


def effective_agent_job(job) -> DiscoveryJob:
    source = job.agent_source_job
    if source is not None and source.workspace_id == job.workspace_id:
        return source
    return job


def workspace_includes_agent_result(workspace_id, entry_id) -> bool:
    needle = str(entry_id)
    rows = DiscoveryJob.objects.filter(workspace_id=workspace_id).values_list(
        "agent_result_ids", flat=True
    )
    return any(needle in (ids or []) for ids in rows)


def row_event_url(row: dict) -> str:
    if not isinstance(row, dict):
        return ""
    payload = row.get("payload") if isinstance(row.get("payload"), dict) else {}
    return str(
        row.get("event_url")
        or row.get("source_url")
        or payload.get("event_url")
        or payload.get("source_url")
        or ""
    )


def _row_start_date(row: dict):
    from datetime import date, datetime

    raw = row.get("start_date") if isinstance(row, dict) else None
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    text = str(raw or "")[:10]
    if not text:
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def hide_rows_matching_directory_urls(ai_rows, agent_rows):
    """Drop AI and agent cards that repeat an upcoming directory listing's URL and edition."""
    from apps.events.services.discovery_verify import (
        editions_agree,
        normalize_event_url,
        upcoming_published_editions,
    )

    rows = list(ai_rows or []) + list(agent_rows or [])
    editions = upcoming_published_editions(row_event_url(row) for row in rows)

    def keep(row):
        key = normalize_event_url(row_event_url(row))
        listed = editions.get(key) or []
        if not key or not listed:
            return True
        start = _row_start_date(row)
        return not any(editions_agree(start, other) for other in listed)

    return (
        [row for row in (ai_rows or []) if keep(row)],
        [row for row in (agent_rows or []) if keep(row)],
    )


def serialize_agent_results(source_job, *, workspace_id, user, exclude_rows):
    """Customer cards for agent drafts on this search only."""
    from django.db.models import Q

    from apps.events.models.discovered_event import SavedDirectoryEntry
    from apps.events.services.directory_recommend import _serialize_directory_entry
    from apps.events.services.discover_intent import keyword_intent
    from apps.events.services.discover_rank import score_directory_match
    from apps.events.services.discovery_verify import names_similar, normalize_event_url
    from apps.platform.models.event_directory import (
        DirectoryReviewStatus,
        DirectoryEntrySource,
        EventDirectoryEntry,
        EventDirectoryStatus,
    )

    ordered_ids = [str(item) for item in (source_job.agent_result_ids or [])]
    if not ordered_ids:
        return []
    today = timezone.localdate()
    linkable = Q(
        status=EventDirectoryStatus.PUBLISHED,
        review_status=DirectoryReviewStatus.APPROVED,
    ) | Q(
        status=EventDirectoryStatus.DRAFT,
        review_status=DirectoryReviewStatus.PENDING,
        source__in=(
            DirectoryEntrySource.EXTERNAL_AGENT,
            DirectoryEntrySource.AI_DISCOVERY,
        ),
    )
    rows = {
        str(entry.id): entry
        for entry in EventDirectoryEntry.objects.filter(id__in=ordered_ids)
        .filter(linkable)
        .filter(
            Q(start_date__isnull=True, end_date__isnull=True)
            | Q(start_date__gte=today)
            | Q(end_date__gte=today)
        )
        .defer(
            "embedding",
            "embedding_model",
            "embedding_hash",
            "embedding_updated_at",
            "search_vector",
        )
    }
    saved_ids = set()
    if getattr(user, "is_authenticated", False):
        saved_ids = {
            str(item)
            for item in SavedDirectoryEntry.objects.filter(
                user=user,
                workspace_id=workspace_id,
            ).values_list("directory_entry_id", flat=True)
        }
    intent = keyword_intent(source_job.prompt or "")
    known_urls = {
        normalize_event_url(url)
        for url in (source_job.known_urls or [])
        if normalize_event_url(url)
    }
    blocked_urls = set(known_urls)
    blocked_names = []
    for row in exclude_rows or []:
        if not isinstance(row, dict):
            continue
        for key in ("event_url", "source_url"):
            normalised = normalize_event_url(row.get(key) or "")
            if normalised:
                blocked_urls.add(normalised)
        name = row.get("name") or row.get("event_name") or ""
        if name:
            blocked_names.append(name)
    results = []
    seen_urls = set()
    seen_names = []
    for entry_id in ordered_ids:
        entry = rows.get(entry_id)
        if entry is None:
            continue
        url = normalize_event_url(entry.event_url or "")
        if url and (url in blocked_urls or url in seen_urls):
            continue
        name = entry.name or ""
        if any(names_similar(name, other) for other in blocked_names + seen_names):
            continue
        score, reasons = score_directory_match(entry, intent, 0.01, None)
        item = _serialize_directory_entry(
            entry,
            score=max(0, int(round(score))),
            vector_score=None,
            is_saved=str(entry.id) in saved_ids,
            match_reasons=reasons,
            dates_unparsed=entry.start_date is None and entry.end_date is None,
        )
        payload = item.get("payload")
        if isinstance(payload, dict):
            payload.pop("evidence", None)
        for key in (
            "verification_label",
            "ai_pending_verification",
            "review_status",
            "verification_status",
            "confidence",
        ):
            item.pop(key, None)
        item.pop("agent_expected", None)
        item.pop("agent_status", None)
        if url:
            seen_urls.add(url)
        if name:
            seen_names.append(name)
        results.append(item)
    return results


def mark_agent_delivery_failed(event_type: str, envelope: dict) -> None:
    """A thin-results webhook that will not be delivered stops the wait."""
    try:
        if event_type != "discovery.thin_results":
            return
        data = (envelope or {}).get("data") or {}
        job_id = data.get("discovery_job_id")
        if not job_id:
            return
        DiscoveryJob.objects.filter(id=job_id, agent_status="pending").update(
            agent_status="failed",
            agent_finished_at=timezone.now(),
        )
    except Exception:
        logger.exception("Could not mark agent delivery as failed")
