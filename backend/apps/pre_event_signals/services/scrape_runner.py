"""Queue or run pre-event scrapes depending on Celery worker availability."""

from __future__ import annotations

import logging

from django.conf import settings

logger = logging.getLogger(__name__)


def celery_workers_available() -> bool:
    """Return True if at least one Celery worker is reachable."""
    if getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False):
        return True
    try:
        from project.celery import app as celery_app

        inspect = celery_app.control.inspect(timeout=1.0)
        if inspect is None:
            return False
        stats = inspect.stats()
        return bool(stats)
    except Exception as exc:
        logger.warning("Celery inspect failed: %s", exc)
        return False


def queue_or_run_scrape(config_id: str) -> tuple[str, dict]:
    """
    Queue scrape via Celery when workers exist; otherwise run synchronously.

    Returns (mode, payload) where mode is 'queued' or 'completed'.
    """
    from apps.pre_event_signals.tasks import run_pre_event_scrape

    if getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False):
        result = run_pre_event_scrape(config_id)
        return "completed", result

    if celery_workers_available():
        run_pre_event_scrape.delay(config_id)
        return "queued", {"config_id": config_id}

    logger.warning(
        "No Celery workers detected — running scrape synchronously for config %s",
        config_id,
    )
    result = run_pre_event_scrape(config_id)
    return "completed", result
