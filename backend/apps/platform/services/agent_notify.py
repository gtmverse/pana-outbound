"""Counters and the optional note back to the person who searched."""

from __future__ import annotations

import logging

from django.conf import settings
from django.core.mail import send_mail
from django.db.models import F
from django.utils import timezone

logger = logging.getLogger(__name__)


def bump_counter(key: str, amount: int = 1) -> None:
    from django.db import IntegrityError

    from apps.platform.models.agent import AgentOpsCounter

    for _attempt in range(2):
        try:
            row, _created = AgentOpsCounter.objects.get_or_create(key=key, defaults={"value": 0})
            AgentOpsCounter.objects.filter(pk=row.pk).update(value=F("value") + amount)
            return
        except IntegrityError:
            continue


def metrics_snapshot() -> dict:
    from apps.platform.models.agent import AgentOpsCounter
    from apps.platform.models.event_directory import DirectoryEntrySource, DirectoryReviewStatus, EventDirectoryEntry

    counters = {row.key: row.value for row in AgentOpsCounter.objects.all()}
    agent_rows = EventDirectoryEntry.objects.filter(source=DirectoryEntrySource.EXTERNAL_AGENT)
    approved = agent_rows.filter(review_status=DirectoryReviewStatus.APPROVED).count()
    rejected = agent_rows.filter(review_status=DirectoryReviewStatus.REJECTED).count()
    pending = agent_rows.filter(review_status=DirectoryReviewStatus.PENDING).count()
    decided = approved + rejected
    return {
        "webhooks_sent": counters.get("webhooks_sent", 0),
        "events_ingested": counters.get("events_ingested", 0),
        "events_approved": approved,
        "events_rejected": rejected,
        "events_pending": pending,
        "approval_rate": round(approved / decided, 2) if decided else None,
    }


def on_agent_entry_reviewed(entry, *, published: bool) -> None:
    from apps.platform.models.event_directory import DirectoryEntrySource, DirectoryReviewStatus

    if entry.source != DirectoryEntrySource.EXTERNAL_AGENT:
        return
    if entry.review_status == DirectoryReviewStatus.APPROVED:
        bump_counter("events_approved")
    elif entry.review_status == DirectoryReviewStatus.REJECTED:
        bump_counter("events_rejected")
    if not published or not getattr(settings, "EXTERNAL_AGENT_NOTIFY_SEARCHER", False):
        return
    job = getattr(entry, "discovery_job", None)
    user = getattr(job, "user", None) if job is not None else None
    email = getattr(user, "email", "") or ""
    if not email:
        return
    workspace = getattr(job, "workspace", None)
    sent = False
    if workspace is not None and user is not None:
        try:
            from apps.notifications.services import create_notification

            note = create_notification(
                workspace=workspace,
                recipient=user,
                category="event",
                verb="agent_event_published",
                title=f"{entry.name} is now in the directory",
                description="An event from your Discover search was reviewed and published.",
                target_url=entry.event_url or "",
                target_id=str(entry.id),
                idempotency_key=f"agent-published:{entry.id}:{user.id}",
            )
            sent = note is not None
        except Exception:
            logger.info("In-app notice skipped for directory entry %s", entry.id)
    if sent:
        return
    try:
        send_mail(
            subject=f"An event from your search is now listed: {entry.name}",
            message=(
                f"{entry.name} was added to the event directory after review.\n"
                f"{entry.event_url or ''}\n"
            ),
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None),
            recipient_list=[email],
            fail_silently=True,
        )
    except Exception:
        logger.exception("Agent searcher email failed for directory entry %s", entry.id)


def notify_searcher_agent_results(job_id) -> None:
    """One neutral note when agent results arrive after the searcher left the page."""
    from datetime import timedelta
    from urllib.parse import quote

    from django.db import transaction

    from apps.events.models.discovery_job import DiscoveryJob

    if not getattr(settings, "EXTERNAL_AGENT_EMAIL_SEARCHER_RESULTS", False):
        return
    with transaction.atomic():
        job = DiscoveryJob.objects.select_for_update().filter(id=job_id).first()
        if job is None or job.agent_notified_at:
            return
        user = job.user
        email = getattr(user, "email", "") or ""
        if not user or not email:
            return
        polled = job.agent_last_polled_at
        if polled and polled >= timezone.now() - timedelta(seconds=90):
            return
        job.agent_notified_at = timezone.now()
        job.save(update_fields=["agent_notified_at"])
        prompt = (job.prompt or "").strip()
        workspace = job.workspace
    short_prompt = prompt[:120]
    base = (getattr(settings, "FRONTEND_URL", "") or "").rstrip("/")
    target = f"{base}/events/discover?q={quote(prompt)}&job={job.id}" if base else ""
    message = f'We found more events for "{short_prompt}".'
    sent = False
    if workspace is not None and user is not None:
        try:
            from apps.notifications.services import create_notification

            note = create_notification(
                workspace=workspace,
                recipient=user,
                category="event",
                verb="agent_results_ready",
                title="More events found for your search",
                description=short_prompt,
                target_url=target,
                target_id=str(job.id),
                idempotency_key=f"agent-results:{job.id}",
            )
            sent = note is not None
        except Exception:
            logger.info("In-app notice skipped for discovery job %s", job.id)
    if sent:
        return
    try:
        send_mail(
            subject="More events found for your search",
            message=message + (f"\n{target}\n" if target else "\n"),
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None),
            recipient_list=[email],
            fail_silently=True,
        )
    except Exception:
        logger.exception("Agent results email failed for discovery job %s", job.id)
