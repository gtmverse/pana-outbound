import logging
from datetime import timedelta

from celery import shared_task
from django.utils import timezone

from apps.pre_event_signals.models import PreEventSignalConfig
from apps.pre_event_signals.services.apify_service import (
    scrape_linkedin_hashtag,
    scrape_twitter_hashtag,
)
from apps.pre_event_signals.services.signal_processor import process_raw_signal
from apps.pre_event_signals.services.speaker_engager import (
    collect_high_engagement_hashtag_posts,
    run_hashtag_post_engager_scrape,
    run_speaker_post_engager_scrape,
)

logger = logging.getLogger(__name__)


@shared_task(name="apps.pre_event_signals.tasks.enrich_signal")
def enrich_signal_task(signal_id: str) -> dict:
    from apps.pre_event_signals.models import SocialSignal
    from apps.pre_event_signals.services.signal_enrichment import enrich_signal

    signal = SocialSignal.objects.get(id=signal_id)
    result = enrich_signal(signal)
    return {"signal_id": signal_id, **result}


@shared_task(name="apps.pre_event_signals.tasks.enrich_signal_lead")
def enrich_signal_lead(lead_id: str, signal_id: str) -> dict:
    from apps.leads.models import Lead
    from apps.leads.services.enrichment import enrich_lead, set_lead_enrichment_status
    from apps.pre_event_signals.models import SocialSignal

    lead = Lead.objects.select_related("workspace", "person").get(id=lead_id)
    signal = SocialSignal.objects.get(id=signal_id)

    hints = {}
    if signal.platform == SocialSignal.Platform.LINKEDIN and signal.social_profile_url:
        hints["linkedin_url"] = signal.social_profile_url
    if signal.platform == SocialSignal.Platform.TWITTER:
        hints["twitter_handle"] = signal.social_handle
    if signal.social_headline:
        hints["headline_hint"] = signal.social_headline

    set_lead_enrichment_status(lead, {"status": "in_progress"})

    try:
        result = enrich_lead(lead, workspace=lead.workspace, hints=hints)
    except Exception as exc:
        logger.exception("Enrichment failed for lead %s: %s", lead_id, exc)
        result = {"status": "failed", "reason": str(exc)}

    set_lead_enrichment_status(lead, result)
    return {"lead_id": lead_id, "signal_id": signal_id, **result}


@shared_task(name="apps.pre_event_signals.tasks.scrape_speaker_post_engagers")
def scrape_speaker_post_engagers(config_id: str) -> dict:
    try:
        config = PreEventSignalConfig.objects.select_related("event", "workspace").get(
            id=config_id
        )
    except PreEventSignalConfig.DoesNotExist:
        logger.warning("PreEventSignalConfig %s not found", config_id)
        return {"skipped": True, "reason": "config_not_found"}

    # is_active only gates Beat scheduling; one-time / chained engager runs always proceed.
    from apps.billing.services.credits.context import credits_scope

    with credits_scope(
        workspace_id=config.workspace_id,
        feature="pre_event_scrape",
        reference_type="signal_config",
        reference_id=str(config.id),
    ):
        stats = run_speaker_post_engager_scrape(config)
    config.last_scraped_at = timezone.now()
    config.save(update_fields=["last_scraped_at"])
    return {"config_id": str(config_id), **stats}


@shared_task(name="apps.pre_event_signals.tasks.scrape_hashtag_post_engagers")
def scrape_hashtag_post_engagers(config_id: str, posts: list[dict]) -> dict:
    try:
        config = PreEventSignalConfig.objects.select_related("event", "workspace").get(
            id=config_id
        )
    except PreEventSignalConfig.DoesNotExist:
        return {"skipped": True, "reason": "config_not_found"}

    from apps.billing.services.credits.context import credits_scope

    with credits_scope(
        workspace_id=config.workspace_id,
        feature="pre_event_scrape",
        reference_type="signal_config",
        reference_id=str(config.id),
    ):
        result = run_hashtag_post_engager_scrape(config, posts)
    return {"config_id": str(config_id), **result}


@shared_task(name="apps.pre_event_signals.tasks.run_pre_event_scrape")
def run_pre_event_scrape(config_id: str) -> dict:
    """
    Execute a scrape for one config.

    Manual/API runs work whether or not scheduled monitoring is enabled.
    Celery Beat only queues configs with is_active=True via schedule_all_active_scrapes.
    """
    try:
        config = PreEventSignalConfig.objects.select_related("event", "workspace").get(
            id=config_id
        )
    except PreEventSignalConfig.DoesNotExist:
        logger.warning("PreEventSignalConfig %s not found", config_id)
        return {"skipped": True, "reason": "config_not_found"}

    from apps.billing.services.credits.context import credits_scope

    with credits_scope(
        workspace_id=config.workspace_id,
        feature="pre_event_scrape",
        reference_type="signal_config",
        reference_id=str(config.id),
    ):
        return _run_pre_event_scrape_body(config)


def _run_pre_event_scrape_body(config) -> dict:
    event = config.event
    workspace = config.workspace
    processed = 0
    skipped_no_handle = 0
    hashtag_engager_posts: list[dict] = []
    scrape_sources: list[dict] = []
    apify_runs: list[dict] = []
    apify_compute_units = 0.0

    def _record_apify(result: dict) -> None:
        nonlocal apify_compute_units
        if result.get("apify_run"):
            apify_runs.append(result["apify_run"])
        units = result.get("compute_units")
        if units is not None:
            apify_compute_units += float(units)

    for tag in config.hashtags or []:
        if not tag:
            continue
        result = scrape_linkedin_hashtag(tag)
        raw_posts = result.get("items") or []
        _record_apify(result)
        scrape_sources.append(
            {
                "type": "linkedin_hashtag",
                "tag": tag,
                "raw_count": result.get("raw_count", 0),
                "normalized_count": result.get("normalized_count", len(raw_posts)),
                "error": result.get("error"),
                "detail": result.get("detail"),
                "actor": result.get("actor"),
                "keyword": result.get("keyword"),
                "run_id": result.get("run_id"),
                "compute_units": result.get("compute_units"),
                "validation": result.get("validation"),
            }
        )
        for raw in raw_posts:
            signal = process_raw_signal(raw, event, workspace, "hashtag_post", "linkedin")
            if signal:
                processed += 1
            else:
                skipped_no_handle += 1
        hashtag_engager_posts.extend(
            collect_high_engagement_hashtag_posts(raw_posts, platform="linkedin")
        )

    for term in config.twitter_search_terms or []:
        if not term:
            continue
        result = scrape_twitter_hashtag(term)
        raw_posts = result.get("items") or []
        _record_apify(result)
        scrape_sources.append(
            {
                "type": "twitter_search",
                "term": term,
                "raw_count": result.get("raw_count", 0),
                "normalized_count": result.get("normalized_count", len(raw_posts)),
                "error": result.get("error"),
                "detail": result.get("detail"),
                "actor": result.get("actor"),
                "keyword": result.get("keyword"),
                "run_id": result.get("run_id"),
                "compute_units": result.get("compute_units"),
                "result_code": result.get("result_code"),
                "validation": result.get("validation"),
            }
        )
        for raw in raw_posts:
            signal = process_raw_signal(raw, event, workspace, "hashtag_post", "twitter")
            if signal:
                processed += 1
            else:
                skipped_no_handle += 1

    payload = dict(config.raw_payload or {})
    payload["last_scrape_result"] = {
        "at": timezone.now().isoformat(),
        "processed": processed,
        "skipped_no_handle": skipped_no_handle,
        "sources": scrape_sources,
        "apify_runs": apify_runs,
        "apify_compute_units": round(apify_compute_units, 4),
    }
    config.raw_payload = payload
    config.last_scraped_at = timezone.now()
    config.save(update_fields=["last_scraped_at", "raw_payload"])

    if hashtag_engager_posts:
        scrape_hashtag_post_engagers.delay(str(config.id), hashtag_engager_posts)

    if config.speaker_handles:
        scrape_speaker_post_engagers.delay(str(config.id))

    return {
        "config_id": str(config.id),
        "event_id": str(event.id),
        "processed": processed,
        "hashtag_engager_posts_queued": len(hashtag_engager_posts),
        "speaker_engager_queued": bool(config.speaker_handles),
        "last_scraped_at": config.last_scraped_at.isoformat(),
    }


@shared_task(name="apps.pre_event_signals.tasks.schedule_all_active_scrapes")
def schedule_all_active_scrapes() -> dict:
    """Beat task — queue scrape only for configs with scheduled monitoring enabled."""
    now = timezone.now()
    queued = 0
    deactivated = 0
    configs = PreEventSignalConfig.objects.filter(is_active=True).select_related("event")

    for config in configs:
        event = config.event
        if event.end_date and event.end_date < now.date():
            config.is_active = False
            config.save(update_fields=["is_active", "updated_at"])
            deactivated += 1
            continue

        if config.last_scraped_at:
            elapsed = now - config.last_scraped_at
            if elapsed < timedelta(hours=config.scrape_frequency_hours):
                continue

        run_pre_event_scrape.delay(str(config.id))
        queued += 1

    return {"queued": queued, "deactivated": deactivated}


@shared_task(name="apps.pre_event_signals.tasks.discover_speakers_task")
def discover_speakers_task(config_id: str, source: str, url: str) -> dict:
    from apps.pre_event_signals.services.speaker_discovery import (
        discover_speakers,
        resolve_discovery_url,
    )

    try:
        config = PreEventSignalConfig.objects.select_related("event", "workspace").get(
            id=config_id
        )
    except PreEventSignalConfig.DoesNotExist:
        return {"skipped": True, "reason": "config_not_found"}

    payload = dict(config.raw_payload or {})
    payload["discovery_status"] = "in_progress"
    config.raw_payload = payload
    config.save(update_fields=["raw_payload", "updated_at"])

    try:
        resolved_url = resolve_discovery_url(source, config.event, config, url)
        fallback_website = (config.event.map_link or "").strip()
        from apps.billing.services.credits.context import credits_scope

        with credits_scope(
            workspace_id=config.workspace_id,
            feature="speaker_discovery",
            reference_type="signal_config",
            reference_id=str(config.id),
        ):
            candidates = discover_speakers(
                source=source,
                url=resolved_url,
                event_name=config.event.name,
                fallback_website_url=fallback_website,
            )
        payload["speaker_candidates"] = candidates
        payload["discovery_status"] = "completed"
        payload["discovery_source"] = source
        payload.pop("discovery_error", None)
    except Exception as exc:
        logger.exception("Speaker discovery failed for config %s: %s", config_id, exc)
        payload["discovery_status"] = "failed"
        payload["discovery_error"] = str(exc)

    config.raw_payload = payload
    config.save(update_fields=["raw_payload", "updated_at"])
    return {
        "config_id": str(config_id),
        "discovery_status": payload.get("discovery_status"),
        "candidate_count": len(payload.get("speaker_candidates") or []),
    }


@shared_task(name="apps.pre_event_signals.tasks.generate_post_event_accuracy_report")
def generate_post_event_accuracy_report(event_id: str) -> dict | None:
    from apps.events.models import Event
    from apps.pre_event_signals.services.accuracy_service import generate_accuracy_report

    event = Event.objects.select_related("workspace").get(id=event_id)
    report = generate_accuracy_report(event, event.workspace)
    if report is None:
        return None
    return {
        "event_id": str(event_id),
        "overall_accuracy_pct": report.overall_accuracy_pct,
        "total_approved": report.total_approved,
    }


@shared_task(name="apps.pre_event_signals.tasks.rescore_events_for_icp_change")
def rescore_events_for_icp_change(event_ids: list[str]) -> dict:
    """Rescore signals and prospect suggestions on events whose ICP changed."""
    from apps.events.models import Event
    from apps.pre_event_signals.services.icp_rescore import rescore_event

    results = []
    for event in Event.objects.filter(id__in=event_ids).select_related("workspace"):
        try:
            results.append(rescore_event(event))
        except Exception:
            logger.exception("ICP rescore failed for event %s", event.id)
    return {"events": results}
