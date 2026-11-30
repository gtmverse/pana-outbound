# event-management/backend/apps/events/tasks.py
import logging
from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.utils import timezone

logger = logging.getLogger(__name__)

REFRESH_COOLDOWN_HOURS = 20


def _discovery_keys_configured(deep_search: bool) -> bool:
    return bool(
        (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
        or (getattr(settings, "PERPLEXITY_API_KEY", "") or "").strip()
    )


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, retry_kwargs={"max_retries": 2})
def refresh_workspace_discovered_events(
    self, workspace_id: str, deep_search: bool = False, force: bool = False
) -> dict:
    from apps.events.models import DiscoveredEvent
    from apps.events.services import event_discovery
    from apps.workspaces.models import Workspace

    if not _discovery_keys_configured(deep_search):
        logger.warning(
            "Skipping AI discovery for %s: no OPENAI_API_KEY / PERPLEXITY_API_KEY (deep=%s)",
            workspace_id,
            deep_search,
        )
        return {"workspace_id": workspace_id, "skipped": True, "reason": "no_api_key"}

    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        logger.warning("Workspace %s not found — skipping discovery.", workspace_id)
        return {"skipped": True, "reason": "workspace_not_found"}

    latest = (
        DiscoveredEvent.objects.filter(workspace=workspace)
        .order_by("-fetched_at")
        .values_list("fetched_at", flat=True)
        .first()
    )
    if (
        not force
        and latest
        and (timezone.now() - latest) < timedelta(hours=REFRESH_COOLDOWN_HOURS)
    ):
        logger.info(
            "Workspace %s refreshed recently (%s) — cooldown, skipping.",
            workspace_id,
            latest.isoformat(),
        )
        return {"workspace_id": workspace_id, "skipped": True, "reason": "cooldown"}

    try:
        stats = event_discovery.run_discovery_for_workspace(
            workspace_id, deep_search=deep_search
        )
        return {"workspace_id": workspace_id, "stats": stats, "ok": True}
    except RuntimeError as e:
        err = str(e)
        if any(
            x in err
            for x in ("OPENAI_API_KEY", "PERPLEXITY_API_KEY", "Configure OPENAI", "Deep search requires")
        ):
            logger.warning("AI event discovery skipped for %s: %s", workspace_id, e)
            return {"workspace_id": workspace_id, "skipped": True, "reason": err}
        logger.exception("AI event discovery failed for workspace %s", workspace_id)
        # raise
        return {
            "workspace_id": workspace_id,
            "ok": False,
            "error": err,
        }
    except Exception as e:
        logger.exception("AI event discovery failed for workspace %s", workspace_id)
        return {
            "workspace_id": workspace_id,
            "ok": False,
            "error": str(e),
        }


@shared_task
def refresh_all_workspaces_ai_events():
    from apps.workspaces.models import Workspace

    total = 0
    batch = []
    for wid in Workspace.objects.values_list("id", flat=True).iterator(chunk_size=50):
        batch.append(wid)
        if len(batch) >= 50:
            for x in batch:
                refresh_workspace_discovered_events.delay(str(x), False)
            total += len(batch)
            batch = []
    for x in batch:
        refresh_workspace_discovered_events.delay(str(x), False)
    total += len(batch)
    logger.info("Queued discovery refresh for %d workspaces.", total)
    return {"queued": total}


@shared_task
def cleanup_stale_discovered_events(days: int = 30):
    from apps.events.models import DiscoveredEvent, DiscoveredEventStatus

    cutoff = timezone.now() - timedelta(days=days)
    deleted, _ = DiscoveredEvent.objects.filter(
        status=DiscoveredEventStatus.STALE, updated_at__lt=cutoff
    ).delete()
    logger.info(
        "Deleted %s stale DiscoveredEvent rows older than %s days.", deleted, days
    )
    return {"deleted": deleted}


@shared_task
def auto_submit_discovered_to_directory_task(
    workspace_id: str,
    matched_ids: list,
    prompt: str = "",
    actor_id: str | None = None,
    job_id: str | None = None,
) -> dict:
    """Save AI rows as directory drafts after the Discover job is already done."""
    from django.contrib.auth import get_user_model

    from apps.events.services.discovered_to_directory import auto_submit_matched_to_directory
    from apps.platform.models.event_directory import EventDirectoryEntry

    actor = None
    if actor_id:
        actor = get_user_model().objects.filter(id=actor_id).first()
    result = auto_submit_matched_to_directory(
        workspace_id,
        list(matched_ids or []),
        prompt=prompt or "",
        actor=actor,
    )
    if job_id and matched_ids:
        EventDirectoryEntry.objects.filter(
            payload__source_discovered_id__in=[str(item) for item in matched_ids]
        ).update(discovery_job_id=job_id)
    return result


@shared_task
def run_discovery_search_job(job_id: str) -> dict:
    from apps.events.services.discovery_jobs import execute_discovery_job

    return execute_discovery_job(job_id)


@shared_task
def fail_stale_discovery_jobs() -> dict:
    from apps.events.services.discovery_jobs import fail_stale_discovery_jobs as mark_failed
    from apps.events.services.discovery_jobs import time_out_agent_jobs

    failed = mark_failed()
    agent_timed_out = time_out_agent_jobs()
    return {"failed": failed, "agent_timed_out": agent_timed_out}


@shared_task
def submit_discovered_directory_batch(workspace_id: str, discovered_ids: list, user_id: str | None = None) -> dict:
    """Fetch official pages and write directory drafts off the request thread."""
    from django.contrib.auth import get_user_model

    from apps.events.services.discovered_to_directory import submit_discovered_ids_to_directory

    actor = None
    if user_id:
        actor = get_user_model().objects.filter(id=user_id).first()
    return submit_discovered_ids_to_directory(workspace_id, discovered_ids, actor=actor)


@shared_task
def mark_past_directory_events() -> dict:
    """Flag directory rows whose end date (or start, if there is no end) has passed.

    Does not delete or unpublish anything.
    """
    from django.db.models import Q

    from apps.platform.models.event_directory import EventDirectoryEntry

    today = timezone.localdate()
    past = EventDirectoryEntry.objects.filter(
        Q(end_date__lt=today) | Q(end_date__isnull=True, start_date__lt=today)
    ).exclude(schedule_flag="past")
    marked = past.update(schedule_flag="past")
    cleared = (
        EventDirectoryEntry.objects.filter(schedule_flag="past")
        .filter(Q(end_date__gte=today) | Q(end_date__isnull=True, start_date__gte=today))
        .update(schedule_flag="")
    )
    logger.info(
        "Directory schedule flags: marked %s past, cleared %s now upcoming.",
        marked,
        cleared,
    )
    return {"marked_past": marked, "cleared": cleared}


@shared_task
def expire_stale_ticket_orders() -> dict:
    """Release seats held by checkouts that were never paid (every minute).

    Open Stripe Checkout pages are closed too, so nobody pays for a hold that ran out.
    """
    from apps.events.models.hosting import EventTicketOrder
    from apps.events.services import payments
    from apps.events.services.ticketing import expire_stale_orders

    sessions = list(
        EventTicketOrder.objects.filter(
            status=EventTicketOrder.Status.PENDING,
            expires_at__lt=timezone.now(),
            provider=EventTicketOrder.Provider.STRIPE,
        )
        .exclude(stripe_checkout_session_id="")
        .values_list("stripe_checkout_session_id", flat=True)
    )
    expired = expire_stale_orders()
    closed = 0
    for session_id in sessions:
        if payments.stripe_expire_session(session_id):
            closed += 1
    return {"expired": expired, "stripe_sessions_closed": closed}
